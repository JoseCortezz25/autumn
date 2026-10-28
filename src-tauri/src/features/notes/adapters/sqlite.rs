//! SQLite adapter for `NoteRepository`. Row types stay private to this module.

use crate::features::groups::domain::GroupId;
use crate::features::notes::domain::{
    MarkdownContent, Note, NoteId, NoteSummary, NoteTitle, SearchQuery,
};
use crate::features::notes::ports::{
    CreateNoteOutcome, MoveNoteOutcome, NewNote, NoteRepository, UpdateNoteOutcome,
};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, OptionalExtension, Row, params};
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
        })
    }

    fn into_domain(self) -> Note {
        Note {
            id: NoteId::from_stored(self.id),
            title: self.title,
            content: self.content,
            group_id: self.group_id.map(GroupId::from_stored),
            version: self.version,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

struct NoteSummaryRow {
    id: String,
    title: String,
    group_id: Option<String>,
    version: i64,
    created_at: i64,
    updated_at: i64,
}

impl NoteSummaryRow {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            title: row.get(1)?,
            group_id: row.get(2)?,
            version: row.get(3)?,
            created_at: row.get(4)?,
            updated_at: row.get(5)?,
        })
    }

    fn into_domain(self) -> NoteSummary {
        NoteSummary {
            id: NoteId::from_stored(self.id),
            title: self.title,
            group_id: self.group_id.map(GroupId::from_stored),
            version: self.version,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

const SELECT_NOTE: &str =
    "SELECT id, title, content, group_id, version, created_at, updated_at FROM notes WHERE id = ?1";

fn load_note(conn: &Connection, id: &str) -> Result<Option<Note>, AppError> {
    Ok(conn
        .query_row(SELECT_NOTE, params![id], NoteRow::from_row)
        .optional()?
        .map(NoteRow::into_domain))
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
        summaries.push(row?.into_domain());
    }
    Ok(summaries)
}

impl NoteRepository for SqliteNoteRepository {
    fn list(&self) -> Result<Vec<NoteSummary>, AppError> {
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, title, group_id, version, created_at, updated_at FROM notes \
                 ORDER BY updated_at DESC, id ASC",
            )?;
            let rows = statement.query_map([], NoteSummaryRow::from_row)?;
            collect_summaries(rows)
        })
    }

    fn search(&self, query: &SearchQuery, limit: usize) -> Result<Vec<NoteSummary>, AppError> {
        let pattern = query.like_pattern();
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        self.database.with_connection(|conn| {
            let mut statement = conn.prepare(
                "SELECT id, title, group_id, version, created_at, updated_at FROM notes \
                 WHERE title LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\' \
                 ORDER BY updated_at DESC, id ASC LIMIT ?2",
            )?;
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
            let id = NoteId::generate();
            tx.execute(
                "INSERT INTO notes (id, title, content, group_id, version, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
                params![
                    id.as_str(),
                    note.title.as_str(),
                    note.content.as_str(),
                    note.group_id.as_ref().map(GroupId::as_str),
                    note.now
                ],
            )?;
            let created = load_note(&tx, id.as_str())?;
            tx.commit()?;
            created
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
            let current: Option<i64> = tx
                .query_row(
                    "SELECT version FROM notes WHERE id = ?1",
                    params![id.as_str()],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(current_version) = current else {
                return Ok(UpdateNoteOutcome::NotFound);
            };
            if current_version != expected_version {
                return Ok(UpdateNoteOutcome::VersionMismatch);
            }
            tx.execute(
                "UPDATE notes SET title = ?2, content = ?3, version = version + 1, updated_at = ?4 \
                 WHERE id = ?1 AND version = ?5",
                params![
                    id.as_str(),
                    title.as_str(),
                    content.as_str(),
                    now,
                    expected_version
                ],
            )?;
            let updated = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(updated.map_or(UpdateNoteOutcome::NotFound, UpdateNoteOutcome::Updated))
        })
    }

    fn delete(&self, id: &NoteId) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let affected = tx.execute("DELETE FROM notes WHERE id = ?1", params![id.as_str()])?;
            tx.commit()?;
            Ok(affected > 0)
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
            let affected = tx.execute(
                "UPDATE notes SET group_id = ?2, updated_at = ?3 WHERE id = ?1",
                params![id.as_str(), group_id.map(GroupId::as_str), now],
            )?;
            if affected == 0 {
                return Ok(MoveNoteOutcome::NoteNotFound);
            }
            let moved = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(moved.map_or(MoveNoteOutcome::NoteNotFound, MoveNoteOutcome::Moved))
        })
    }
}
