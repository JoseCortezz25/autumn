//! SQLite adapter for `NoteRepository`. Row types stay private to this module.

use crate::features::databases::domain::DatabaseId;
use crate::features::groups::domain::GroupId;
use crate::features::meetings::adapters::sqlite::{
    has_live_meeting_in_note_tree, live_meeting_in_note_error,
};
use crate::features::notes::domain::{
    Backlink, DailyNoteCount, MAX_NOTE_CONTENT_BYTES, MarkdownContent, Note, NoteGraph,
    NoteGraphLink, NoteIcon, NoteIconColor, NoteId, NotePlacement, NoteStats, NoteSummary,
    NoteTitle, NoteTitleEntry, SearchQuery, TimezoneOffset,
};
use crate::features::notes::links::{
    extract_links, indexed_links, is_linkable_title, normalize_link_key, rewrite_links,
    snippet_around,
};
use crate::features::notes::page_markers::{append_page_marker, remove_page_markers};
use crate::features::notes::ports::{
    CreateNoteOutcome, MoveNoteOutcome, MoveNoteToParentOutcome, NewNote, NoteRepository,
    PageMarkerPlacement, ReorderNoteOutcome, UpdateNoteOutcome,
};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Map, Value};
use std::sync::Arc;

pub struct SqliteNoteRepository {
    database: Arc<Database>,
}

impl SqliteNoteRepository {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

struct NoteRow {
    id: String,
    title: String,
    content: String,
    group_id: Option<String>,
    version: i64,
    created_at: i64,
    updated_at: i64,
    parent_id: Option<String>,
    database_id: Option<String>,
    properties: String,
    pinned_at: Option<i64>,
    icon: Option<String>,
    icon_color: Option<String>,
}

impl NoteRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            title: row.get(1)?,
            content: row.get(2)?,
            group_id: row.get(3)?,
            version: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
            parent_id: row.get(7)?,
            database_id: row.get(8)?,
            properties: row.get(9)?,
            pinned_at: row.get(10)?,
            icon: row.get(11)?,
            icon_color: row.get(12)?,
        })
    }

    fn into_domain(self) -> Result<Note, AppError> {
        Ok(Note {
            id: NoteId::from_stored(self.id),
            title: self.title,
            content: self.content,
            group_id: self.group_id.map(GroupId::from_stored),
            version: self.version,
            created_at: self.created_at,
            updated_at: self.updated_at,
            parent_id: self.parent_id.map(NoteId::from_stored),
            database_id: self.database_id.map(DatabaseId::from_stored),
            properties: parse_properties(&self.properties)?,
            pinned_at: self.pinned_at,
            icon: self.icon,
            icon_color: self.icon_color,
        })
    }
}

/// Stored `properties` must be a JSON object; anything else is storage corruption.
fn parse_properties(raw: &str) -> Result<Map<String, Value>, AppError> {
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Err(AppError::storage("A stored note has invalid properties.")),
    }
}

struct NoteSummaryRow {
    id: String,
    title: String,
    group_id: Option<String>,
    version: i64,
    created_at: i64,
    updated_at: i64,
    parent_id: Option<String>,
    database_id: Option<String>,
    position: i64,
    pinned_at: Option<i64>,
    icon: Option<String>,
    icon_color: Option<String>,
}

/// Columns read by `NoteSummaryRow::from_row`, in that order.
const SUMMARY_COLUMNS: &str = "id, title, group_id, version, created_at, updated_at, parent_id, \
     database_id, position, pinned_at, icon, icon_color";

impl NoteSummaryRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            title: row.get(1)?,
            group_id: row.get(2)?,
            version: row.get(3)?,
            created_at: row.get(4)?,
            updated_at: row.get(5)?,
            parent_id: row.get(6)?,
            database_id: row.get(7)?,
            position: row.get(8)?,
            pinned_at: row.get(9)?,
            icon: row.get(10)?,
            icon_color: row.get(11)?,
        })
    }

    fn into_domain(self) -> Result<NoteSummary, AppError> {
        Ok(NoteSummary {
            id: NoteId::from_stored(self.id),
            title: self.title,
            group_id: self.group_id.map(GroupId::from_stored),
            version: self.version,
            created_at: self.created_at,
            updated_at: self.updated_at,
            parent_id: self.parent_id.map(NoteId::from_stored),
            database_id: self.database_id.map(DatabaseId::from_stored),
            position: self.position,
            pinned_at: self.pinned_at,
            icon: self.icon,
            icon_color: self.icon_color,
        })
    }
}

/// Full note projection, shared with the databases adapter.
pub(crate) const SELECT_NOTE: &str = "SELECT id, title, content, group_id, version, created_at, \
     updated_at, parent_id, database_id, properties, pinned_at, icon, icon_color \
     FROM notes WHERE id = ?1";

pub(crate) fn load_note(conn: &Connection, id: &str) -> Result<Option<Note>, AppError> {
    conn.query_row(SELECT_NOTE, params![id], NoteRow::from_row)
        .optional()?
        .map(NoteRow::into_domain)
        .transpose()
}

/// Replaces the link index rows of `note_id` with the links of `content`.
pub(crate) fn write_link_index(
    conn: &Connection,
    note_id: &str,
    content: &str,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM note_links WHERE source_note_id = ?1",
        params![note_id],
    )?;
    let mut insert = conn.prepare_cached(
        "INSERT INTO note_links (source_note_id, position, target_title, target_key, alias) \
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (position, link) in indexed_links(content).iter().enumerate() {
        let position = i64::try_from(position).unwrap_or(i64::MAX);
        insert.execute(params![
            note_id,
            position,
            link.target,
            link.key(),
            link.alias
        ])?;
    }
    Ok(())
}

/// Everything a new note row needs. Shared by the notes use cases and by the
/// meetings feature, which creates a call's host note in its own transaction.
pub(crate) struct NoteInsert<'a> {
    pub id: &'a NoteId,
    pub title: &'a NoteTitle,
    pub content: &'a MarkdownContent,
    pub group_id: Option<&'a GroupId>,
    pub parent_id: Option<&'a NoteId>,
    pub icon: Option<&'a NoteIcon>,
    pub icon_color: Option<NoteIconColor>,
    pub now: i64,
}

/// Top-level notes of one group (`NULL`: ungrouped), the set `position` orders.
const TOP_LEVEL_IN_GROUP: &str =
    "group_id IS ?1 AND parent_id IS NULL AND database_id IS NULL AND id <> ?2";

/// Position that lists a note first among the top-level notes of `group_id`
/// (`excluded_id` itself is ignored, so a note already there can move up).
fn top_position(
    conn: &Connection,
    group_id: Option<&str>,
    excluded_id: &str,
) -> Result<i64, AppError> {
    let min: Option<i64> = conn.query_row(
        &format!("SELECT MIN(position) FROM notes WHERE {TOP_LEVEL_IN_GROUP}"),
        params![group_id, excluded_id],
        |row| row.get(0),
    )?;
    Ok(min.map_or(0, |min| min.saturating_sub(1)))
}

/// Inserts a note row and its link index. A new note is listed first in its group.
pub(crate) fn insert_note(conn: &Connection, note: &NoteInsert<'_>) -> Result<(), AppError> {
    let group_id = note.group_id.map(GroupId::as_str);
    let position = top_position(conn, group_id, note.id.as_str())?;
    conn.execute(
        "INSERT INTO notes (id, title, title_key, content, group_id, parent_id, version, \
         created_at, updated_at, position, icon, icon_color) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7, ?8, ?9, ?10)",
        params![
            note.id.as_str(),
            note.title.as_str(),
            normalize_link_key(note.title.as_str()),
            note.content.as_str(),
            group_id,
            note.parent_id.map(NoteId::as_str),
            note.now,
            position,
            note.icon.map(NoteIcon::as_str),
            note.icon_color.map(NoteIconColor::as_str)
        ],
    )?;
    write_link_index(conn, note.id.as_str(), note.content.as_str())
}

/// Writes a title and/or content change under the optimistic version guard.
/// Runs inside the caller's transaction; propagates renames (contract §9.4).
/// `content: None` renames only: the stored content and its link index stay as
/// they are (the databases feature renames rows this way).
pub(crate) fn apply_update(
    conn: &Connection,
    id: &NoteId,
    title: &NoteTitle,
    content: Option<&MarkdownContent>,
    expected_version: i64,
    now: i64,
) -> Result<UpdateNoteOutcome, AppError> {
    let current: Option<(i64, String)> = conn
        .query_row(
            "SELECT version, title FROM notes WHERE id = ?1",
            params![id.as_str()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((current_version, old_title)) = current else {
        return Ok(UpdateNoteOutcome::NotFound);
    };
    if current_version != expected_version {
        return Ok(UpdateNoteOutcome::VersionMismatch);
    }
    let old_key = normalize_link_key(&old_title);
    let new_key = normalize_link_key(title.as_str());
    let is_rename = old_key != new_key;
    let was_resolution = is_rename && resolve_key(conn, &old_key)?.as_deref() == Some(id.as_str());
    if let Some(content) = content {
        conn.execute(
            "UPDATE notes SET title = ?2, title_key = ?3, content = ?4, version = version + 1, \
             updated_at = ?5 WHERE id = ?1 AND version = ?6",
            params![
                id.as_str(),
                title.as_str(),
                new_key,
                content.as_str(),
                now,
                expected_version
            ],
        )?;
        write_link_index(conn, id.as_str(), content.as_str())?;
    } else {
        conn.execute(
            "UPDATE notes SET title = ?2, title_key = ?3, version = version + 1, \
             updated_at = ?4 WHERE id = ?1 AND version = ?5",
            params![id.as_str(), title.as_str(), new_key, now, expected_version],
        )?;
    }
    if was_resolution
        && is_linkable_title(title.as_str())
        && resolve_key(conn, &new_key)?.as_deref() == Some(id.as_str())
    {
        propagate_rename(conn, id.as_str(), &old_title, title.as_str(), now)?;
    }
    let updated = load_note(conn, id.as_str())?;
    Ok(updated
        .map(Box::new)
        .map_or(UpdateNoteOutcome::NotFound, UpdateNoteOutcome::Updated))
}

/// Resolution rule (contract §9.2): the oldest note with the key.
fn resolve_key(conn: &Connection, key: &str) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT id FROM notes WHERE title_key = ?1 ORDER BY created_at ASC, id ASC LIMIT 1",
            params![key],
            |row| row.get(0),
        )
        .optional()?)
}

/// Rewrites links to the renamed note in every other note (contract §9.4).
/// Runs inside the caller's transaction, after the renamed note was written.
fn propagate_rename(
    conn: &Connection,
    note_id: &str,
    old_title: &str,
    new_title: &str,
    now: i64,
) -> Result<(), AppError> {
    let old_key = normalize_link_key(old_title);
    let sources: Vec<(String, String)> = conn
        .prepare(
            "SELECT n.id, n.content FROM notes n WHERE n.id <> ?2 AND EXISTS \
             (SELECT 1 FROM note_links l WHERE l.source_note_id = n.id AND l.target_key = ?1) \
             ORDER BY n.id",
        )?
        .query_map(params![old_key, note_id], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect::<Result<_, _>>()?;
    for (source_id, content) in sources {
        let rewritten = rewrite_links(&content, old_title, new_title);
        if rewritten == content || rewritten.len() > MAX_NOTE_CONTENT_BYTES {
            continue;
        }
        conn.execute(
            "UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1",
            params![source_id, rewritten, now],
        )?;
        write_link_index(conn, &source_id, &rewritten)?;
    }
    Ok(())
}

/// v2 migration step: fills `notes.title_key` and `note_links` for every note.
pub(crate) fn backfill_link_index(conn: &rusqlite::Transaction<'_>) -> Result<(), AppError> {
    let notes: Vec<(String, String, String)> = conn
        .prepare("SELECT id, title, content FROM notes")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    for (id, title, content) in notes {
        conn.execute(
            "UPDATE notes SET title_key = ?2 WHERE id = ?1",
            params![id, normalize_link_key(&title)],
        )?;
        write_link_index(conn, &id, &content)?;
    }
    Ok(())
}

/// Rewrites `parent_id`'s content with `edit` (contract §13). Runs inside the
/// caller's transaction. A parent that is missing, that `edit` leaves unchanged
/// (`None`), or whose new content would exceed the content limit is left as it
/// is; otherwise it gets `version + 1`, `updated_at = now` and a rebuilt link index.
fn rewrite_parent_content(
    conn: &Connection,
    parent_id: &str,
    now: i64,
    edit: impl FnOnce(&str) -> Option<String>,
) -> Result<(), AppError> {
    let content: Option<String> = conn
        .query_row(
            "SELECT content FROM notes WHERE id = ?1",
            params![parent_id],
            |row| row.get(0),
        )
        .optional()?;
    let Some(next) = content.as_deref().and_then(edit) else {
        return Ok(());
    };
    if next.len() > MAX_NOTE_CONTENT_BYTES {
        return Ok(());
    }
    conn.execute(
        "UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1",
        params![parent_id, next, now],
    )?;
    write_link_index(conn, parent_id, &next)
}

/// Appends `<!-- page: child_id -->` to the parent unless it already has one.
pub(crate) fn add_page_marker(
    conn: &Connection,
    parent_id: &str,
    child_id: &str,
    now: i64,
) -> Result<(), AppError> {
    rewrite_parent_content(conn, parent_id, now, |content| {
        append_page_marker(content, child_id)
    })
}

/// Removes every `<!-- page: child_id -->` line from the parent.
pub(crate) fn remove_page_marker(
    conn: &Connection,
    parent_id: &str,
    child_id: &str,
    now: i64,
) -> Result<(), AppError> {
    rewrite_parent_content(conn, parent_id, now, |content| {
        remove_page_markers(content, child_id)
    })
}

fn note_exists(conn: &Connection, note_id: &str) -> Result<bool, AppError> {
    let found: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM notes WHERE id = ?1",
            params![note_id],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found.is_some())
}

/// True when `candidate` is `ancestor` itself or lies below it in the hierarchy.
pub(crate) fn is_self_or_descendant(
    conn: &Connection,
    candidate: &str,
    ancestor: &str,
) -> Result<bool, AppError> {
    let found: Option<i64> = conn
        .query_row(
            "WITH RECURSIVE chain(id) AS ( \
                 SELECT ?1 \
                 UNION \
                 SELECT n.parent_id FROM notes n JOIN chain c ON n.id = c.id \
                 WHERE n.parent_id IS NOT NULL \
             ) SELECT 1 FROM chain WHERE id = ?2 LIMIT 1",
            params![candidate, ancestor],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found.is_some())
}

fn group_exists(conn: &Connection, group_id: &GroupId) -> Result<bool, AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM groups WHERE id = ?1",
            params![group_id.as_str()],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

fn collect_summaries(
    rows: impl Iterator<Item = rusqlite::Result<NoteSummaryRow>>,
) -> Result<Vec<NoteSummary>, AppError> {
    let mut summaries = Vec::new();
    for row in rows {
        summaries.push(row?.into_domain()?);
    }
    Ok(summaries)
}

impl NoteRepository for SqliteNoteRepository {
    fn list(&self) -> Result<Vec<NoteSummary>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {SUMMARY_COLUMNS} FROM notes \
                 ORDER BY updated_at DESC, id ASC",
            ))?;
            let rows = statement.query_map([], NoteSummaryRow::from_row)?;
            collect_summaries(rows)
        })
    }

    fn search(&self, query: &SearchQuery, limit: usize) -> Result<Vec<NoteSummary>, AppError> {
        let pattern = query.like_pattern();
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(&format!(
                "SELECT {SUMMARY_COLUMNS} FROM notes \
                 WHERE title LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\' \
                 ORDER BY updated_at DESC, id ASC LIMIT ?2",
            ))?;
            let rows = statement.query_map(params![pattern, limit], NoteSummaryRow::from_row)?;
            collect_summaries(rows)
        })
    }

    fn get(&self, id: &NoteId) -> Result<Option<Note>, AppError> {
        self.database
            .with_connection(|conn| load_note(conn, id.as_str()))
    }

    fn create(&self, note: NewNote) -> Result<CreateNoteOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if let Some(group_id) = &note.group_id
                && !group_exists(&tx, group_id)?
            {
                return Ok(CreateNoteOutcome::GroupNotFound);
            }
            if let Some(parent_id) = &note.parent_id
                && !note_exists(&tx, parent_id.as_str())?
            {
                return Ok(CreateNoteOutcome::ParentNotFound);
            }
            let id = NoteId::generate();
            // A new note has no children, so it cannot create a cycle.
            insert_note(
                &tx,
                &NoteInsert {
                    id: &id,
                    title: &note.title,
                    content: &note.content,
                    group_id: note.group_id.as_ref(),
                    parent_id: note.parent_id.as_ref(),
                    icon: note.icon.as_ref(),
                    icon_color: note.icon_color,
                    now: note.now,
                },
            )?;
            if let Some(parent_id) = &note.parent_id
                && note.page_marker == PageMarkerPlacement::AppendToParent
            {
                add_page_marker(&tx, parent_id.as_str(), id.as_str(), note.now)?;
            }
            let created = load_note(&tx, id.as_str())?;
            tx.commit()?;
            created
                .map(Box::new)
                .map(CreateNoteOutcome::Created)
                .ok_or_else(|| AppError::internal("The created note could not be read back."))
        })
    }

    fn update(
        &self,
        id: &NoteId,
        title: &NoteTitle,
        content: &MarkdownContent,
        expected_version: i64,
        now: i64,
    ) -> Result<UpdateNoteOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let outcome = apply_update(&tx, id, title, Some(content), expected_version, now)?;
            tx.commit()?;
            Ok(outcome)
        })
    }

    fn delete(&self, id: &NoteId, now: i64) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            // A meeting hosted by the note (or a note below it) cannot be
            // deleted while it is recording or paused.
            if has_live_meeting_in_note_tree(&tx, id.as_str())? {
                return Err(live_meeting_in_note_error());
            }
            // A page leaves its parent's content with it (contract §13); its
            // descendants go through `ON DELETE CASCADE`.
            let parent: Option<Option<String>> = tx
                .query_row(
                    "SELECT parent_id FROM notes WHERE id = ?1 AND database_id IS NULL",
                    params![id.as_str()],
                    |row| row.get(0),
                )
                .optional()?;
            if let Some(Some(parent_id)) = parent {
                remove_page_marker(&tx, &parent_id, id.as_str(), now)?;
            }
            // The meetings it hosts go with it (see the v15 trigger).
            let affected = tx.execute("DELETE FROM notes WHERE id = ?1", params![id.as_str()])?;
            tx.commit()?;
            Ok(affected > 0)
        })
    }

    fn list_titles(&self) -> Result<Vec<NoteTitleEntry>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, title, created_at, icon, icon_color FROM notes \
                 ORDER BY created_at ASC, id ASC",
            )?;
            let rows = statement.query_map([], |row| {
                Ok(NoteTitleEntry {
                    id: NoteId::from_stored(row.get(0)?),
                    title: row.get(1)?,
                    created_at: row.get(2)?,
                    icon: row.get(3)?,
                    icon_color: row.get(4)?,
                })
            })?;
            Ok(rows.collect::<Result<_, _>>()?)
        })
    }

    fn resolve_key(&self, key: &str) -> Result<Option<NoteId>, AppError> {
        self.database
            .with_connection(|conn| Ok(resolve_key(conn, key)?.map(NoteId::from_stored)))
    }

    fn backlinks(&self, id: &NoteId) -> Result<Option<Vec<Backlink>>, AppError> {
        self.database.with_connection(|conn| {
            let key: Option<String> = conn
                .query_row(
                    "SELECT title_key FROM notes WHERE id = ?1",
                    params![id.as_str()],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(key) = key else {
                return Ok(None);
            };
            if resolve_key(conn, &key)?.as_deref() != Some(id.as_str()) {
                return Ok(Some(Vec::new()));
            }
            let mut statement = conn.prepare(
                "SELECT n.id, n.title, n.group_id, n.version, n.created_at, n.updated_at, \
                 n.parent_id, n.database_id, n.position, n.pinned_at, n.icon, n.icon_color, \
                 n.content, COUNT(*) \
                 FROM note_links l JOIN notes n ON n.id = l.source_note_id \
                 WHERE l.target_key = ?1 AND l.source_note_id <> ?2 \
                 GROUP BY n.id ORDER BY n.updated_at DESC, n.id ASC",
            )?;
            let rows = statement.query_map(params![key, id.as_str()], |row| {
                let summary = NoteSummaryRow::from_row(row)?;
                let content: String = row.get(12)?;
                let count: i64 = row.get(13)?;
                Ok((summary, content, count))
            })?;
            let mut backlinks = Vec::new();
            for row in rows {
                let (summary, content, count) = row?;
                let snippet = extract_links(&content)
                    .into_iter()
                    .find(|link| link.key() == key)
                    .map(|link| snippet_around(&content, link.from, link.to))
                    .unwrap_or_default();
                backlinks.push(Backlink {
                    source: summary.into_domain()?,
                    snippet,
                    link_count: usize::try_from(count).unwrap_or(0),
                });
            }
            Ok(Some(backlinks))
        })
    }

    fn graph(&self) -> Result<NoteGraph, AppError> {
        let notes = self.list()?;
        let links = self.database.with_connection(|conn| {
            // Bare columns with MIN() come from the first link of each pair.
            let mut statement = conn.prepare(
                "SELECT l.source_note_id, l.target_key, l.target_title, MIN(l.position), \
                 (SELECT t.id FROM notes t WHERE t.title_key = l.target_key \
                  ORDER BY t.created_at ASC, t.id ASC LIMIT 1) \
                 FROM note_links l GROUP BY l.source_note_id, l.target_key \
                 ORDER BY l.source_note_id ASC, MIN(l.position) ASC",
            )?;
            let rows = statement.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(4)?,
                ))
            })?;
            let mut links = Vec::new();
            for row in rows {
                let (source_id, target_key, target_title, target_id) = row?;
                if target_id.as_deref() == Some(source_id.as_str()) {
                    continue;
                }
                links.push(NoteGraphLink {
                    source_id: NoteId::from_stored(source_id),
                    target_id: target_id.map(NoteId::from_stored),
                    target_key,
                    target_title,
                });
            }
            Ok(links)
        })?;
        Ok(NoteGraph { notes, links })
    }

    fn stats(&self, offset: TimezoneOffset) -> Result<NoteStats, AppError> {
        self.database.with_connection(|conn| {
            // A read transaction keeps the totals and the day counts consistent.
            let tx = conn.transaction()?;
            let count = |sql: &str| tx.query_row(sql, [], |row| row.get::<_, i64>(0));
            let total_notes = count("SELECT COUNT(*) FROM notes")?;
            let total_groups = count("SELECT COUNT(*) FROM groups")?;
            let total_links = count(
                "SELECT COUNT(*) FROM (SELECT DISTINCT source_note_id, target_key FROM note_links)",
            )?;
            // `created_at` is Unix ms; shifting by the offset before `date()`
            // yields the viewer's local calendar day.
            let daily_counts = {
                let mut statement = tx.prepare(
                    "SELECT date((created_at + ?1 * 60000) / 1000, 'unixepoch') AS day, COUNT(*) \
                     FROM notes GROUP BY day ORDER BY day ASC",
                )?;
                let rows = statement.query_map(params![offset.minutes()], |row| {
                    Ok(DailyNoteCount {
                        day: row.get(0)?,
                        count: row.get(1)?,
                    })
                })?;
                rows.collect::<rusqlite::Result<Vec<_>>>()?
            };
            tx.commit()?;
            Ok(NoteStats {
                total_notes,
                total_groups,
                total_links,
                daily_counts,
            })
        })
    }

    fn move_to_group(
        &self,
        id: &NoteId,
        group_id: Option<&GroupId>,
        now: i64,
    ) -> Result<MoveNoteOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if let Some(group_id) = group_id
                && !group_exists(&tx, group_id)?
            {
                return Ok(MoveNoteOutcome::GroupNotFound);
            }
            // Moving does not bump `version`: it never conflicts with content edits.
            // The note is listed first in its new group.
            let group_id = group_id.map(GroupId::as_str);
            let position = top_position(&tx, group_id, id.as_str())?;
            let affected = tx.execute(
                "UPDATE notes SET group_id = ?2, updated_at = ?3, position = ?4 WHERE id = ?1",
                params![id.as_str(), group_id, now, position],
            )?;
            if affected == 0 {
                return Ok(MoveNoteOutcome::NoteNotFound);
            }
            let moved = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(moved
                .map(Box::new)
                .map_or(MoveNoteOutcome::NoteNotFound, MoveNoteOutcome::Moved))
        })
    }

    fn move_to_parent(
        &self,
        id: &NoteId,
        expected_version: i64,
        parent_id: Option<&NoteId>,
        now: i64,
    ) -> Result<MoveNoteToParentOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(MoveNoteToParentOutcome::NoteNotFound);
            };
            if current.version != expected_version {
                return Ok(MoveNoteToParentOutcome::VersionMismatch);
            }
            if current.database_id.is_some() {
                return Ok(MoveNoteToParentOutcome::IsDatabaseRow);
            }
            if let Some(parent) = parent_id {
                if !note_exists(&tx, parent.as_str())? {
                    return Ok(MoveNoteToParentOutcome::ParentNotFound);
                }
                if is_self_or_descendant(&tx, parent.as_str(), id.as_str())? {
                    return Ok(MoveNoteToParentOutcome::IntoOwnDescendant);
                }
            }
            // A page that becomes top-level is listed first in its group.
            let position = if parent_id.is_none() && current.parent_id.is_some() {
                Some(top_position(
                    &tx,
                    current.group_id.as_ref().map(GroupId::as_str),
                    id.as_str(),
                )?)
            } else {
                None
            };
            let changed = tx.execute(
                "UPDATE notes SET parent_id = ?2, version = version + 1, updated_at = ?3, \
                 position = COALESCE(?5, position) \
                 WHERE id = ?1 AND version = ?4 AND database_id IS NULL",
                params![
                    id.as_str(),
                    parent_id.map(NoteId::as_str),
                    now,
                    expected_version,
                    position
                ],
            )?;
            if changed == 0 {
                return Ok(MoveNoteToParentOutcome::VersionMismatch);
            }
            let old_parent = current.parent_id.as_ref().map(NoteId::as_str);
            let new_parent = parent_id.map(NoteId::as_str);
            if old_parent != new_parent {
                if let Some(old_parent) = old_parent {
                    remove_page_marker(&tx, old_parent, id.as_str(), now)?;
                }
                if let Some(new_parent) = new_parent {
                    add_page_marker(&tx, new_parent, id.as_str(), now)?;
                }
            }
            let moved = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(moved.map(Box::new).map_or(
                MoveNoteToParentOutcome::NoteNotFound,
                MoveNoteToParentOutcome::Moved,
            ))
        })
    }

    fn reorder(
        &self,
        id: &NoteId,
        anchor_id: &NoteId,
        placement: NotePlacement,
    ) -> Result<ReorderNoteOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(note) = load_note(&tx, id.as_str())? else {
                return Ok(ReorderNoteOutcome::NoteNotFound);
            };
            let Some(anchor) = load_note(&tx, anchor_id.as_str())? else {
                return Ok(ReorderNoteOutcome::AnchorNotFound);
            };
            let is_top_level = |note: &Note| note.parent_id.is_none() && note.database_id.is_none();
            if !is_top_level(&note) || !is_top_level(&anchor) {
                return Ok(ReorderNoteOutcome::NotTopLevel);
            }
            let group_id = anchor.group_id.as_ref().map(GroupId::as_str);
            let mut ordered: Vec<String> = tx
                .prepare(&format!(
                    "SELECT id FROM notes WHERE {TOP_LEVEL_IN_GROUP} \
                     ORDER BY position ASC, updated_at DESC, id ASC"
                ))?
                .query_map(params![group_id, id.as_str()], |row| row.get(0))?
                .collect::<Result<_, _>>()?;
            let Some(anchor_index) = ordered.iter().position(|other| other == anchor_id.as_str())
            else {
                return Ok(ReorderNoteOutcome::AnchorNotFound);
            };
            let index = match placement {
                NotePlacement::Before => anchor_index,
                NotePlacement::After => anchor_index + 1,
            };
            ordered.insert(index, id.as_str().to_owned());
            // Renumbers the whole group 0..n. Neither `version` nor
            // `updated_at` change: ordering is not an edit (contract §3.1).
            let mut update = tx.prepare_cached(
                "UPDATE notes SET position = ?2 WHERE id = ?1 AND position <> ?2",
            )?;
            for (position, other) in ordered.iter().enumerate() {
                update.execute(params![other, i64::try_from(position).unwrap_or(i64::MAX)])?;
            }
            drop(update);
            tx.execute(
                "UPDATE notes SET group_id = ?2 WHERE id = ?1",
                params![id.as_str(), group_id],
            )?;
            let reordered = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(reordered.map(Box::new).map_or(
                ReorderNoteOutcome::NoteNotFound,
                ReorderNoteOutcome::Reordered,
            ))
        })
    }

    fn pin(&self, id: &NoteId, now: i64) -> Result<Option<Note>, AppError> {
        self.write_pin(id, Some(now))
    }

    fn unpin(&self, id: &NoteId) -> Result<Option<Note>, AppError> {
        self.write_pin(id, None)
    }

    fn set_icon(
        &self,
        id: &NoteId,
        icon: Option<&NoteIcon>,
        icon_color: Option<NoteIconColor>,
    ) -> Result<Option<Note>, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if !note_exists(&tx, id.as_str())? {
                return Ok(None);
            }
            tx.execute(
                "UPDATE notes SET icon = ?2, icon_color = ?3 WHERE id = ?1",
                params![
                    id.as_str(),
                    icon.map(NoteIcon::as_str),
                    icon_color.map(NoteIconColor::as_str)
                ],
            )?;
            let note = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(note)
        })
    }
}

impl SqliteNoteRepository {
    /// Pins (`Some(now)`) or unpins (`None`) a note and reads it back, in one
    /// transaction. Pinning keeps the first `pinned_at` of a pinned note;
    /// neither touches `version` or `updated_at` (contract §3.2). `None` when
    /// the note does not exist.
    fn write_pin(&self, id: &NoteId, pinned_at: Option<i64>) -> Result<Option<Note>, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if !note_exists(&tx, id.as_str())? {
                return Ok(None);
            }
            tx.execute(
                "UPDATE notes SET pinned_at = ?2 \
                 WHERE id = ?1 AND (?2 IS NULL OR pinned_at IS NULL)",
                params![id.as_str(), pinned_at],
            )?;
            let note = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(note)
        })
    }
}
