//! Note use cases, shared by UI commands and (future) MCP tools.

use super::domain::{
    Backlink, LinkTarget, MAX_SEARCH_RESULTS, MarkdownContent, Note, NoteGraph, NoteIcon,
    NoteIconColor, NoteId, NotePlacement, NoteStats, NoteSummary, NoteTitle, NoteTitleEntry,
    SearchQuery, TimezoneOffset, random_note_icon,
};
use super::ports::{
    CreateNoteOutcome, MoveNoteOutcome, MoveNoteToParentOutcome, NewNote, NoteRepository,
    PageMarkerPlacement, ReorderNoteOutcome, UpdateNoteOutcome,
};
use crate::features::groups::domain::GroupId;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

#[derive(Default)]
pub struct CreateNoteInput<'a> {
    pub title: Option<&'a str>,
    pub content: Option<String>,
    pub group_id: Option<&'a str>,
    /// Host note of the new page; `None` creates a top-level note.
    pub parent_id: Option<&'a str>,
    /// Explicit icon slug; `None` assigns a random icon from the default pool.
    pub icon: Option<&'a str>,
    /// Explicit tint color; `None` assigns a random vibrant color when `icon` is `None`.
    pub icon_color: Option<&'a str>,
}

pub struct UpdateNoteInput<'a> {
    pub note_id: &'a str,
    pub title: &'a str,
    pub content: String,
    pub expected_version: i64,
}

fn note_not_found() -> AppError {
    AppError::not_found("The note does not exist.")
}

fn group_not_found() -> AppError {
    AppError::not_found("The group does not exist.")
}

fn parent_not_found() -> AppError {
    AppError::not_found("The parent note does not exist.")
}

fn parse_optional_group(raw: Option<&str>) -> Result<Option<GroupId>, AppError> {
    raw.map(GroupId::parse).transpose()
}

fn parse_optional_note(raw: Option<&str>) -> Result<Option<NoteId>, AppError> {
    raw.map(NoteId::parse).transpose()
}

pub fn list_notes(repository: &dyn NoteRepository) -> Result<Vec<NoteSummary>, AppError> {
    repository.list()
}

pub fn search_notes(
    repository: &dyn NoteRepository,
    query: &str,
) -> Result<Vec<NoteSummary>, AppError> {
    let query = SearchQuery::parse(query)?;
    if query.is_empty() {
        return repository.list();
    }
    repository.search(&query, MAX_SEARCH_RESULTS)
}

pub fn get_note(repository: &dyn NoteRepository, note_id: &str) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    repository.get(&id)?.ok_or_else(note_not_found)
}

/// Creates a note. A page created under a parent gets its page marker
/// appended to the parent's content (contract §13). The app goes through
/// `create_note_with_marker`; tests of every feature use this shorthand.
#[cfg(test)]
pub fn create_note(
    repository: &dyn NoteRepository,
    input: CreateNoteInput<'_>,
) -> Result<Note, AppError> {
    create_note_with_marker(repository, input, PageMarkerPlacement::AppendToParent)
}

/// `create_note`, saying who writes the page marker into the parent: the
/// editor's `/page` command inserts it at the caret itself
/// (`PageMarkerPlacement::InsertedByCaller`), so the parent is not touched.
pub fn create_note_with_marker(
    repository: &dyn NoteRepository,
    input: CreateNoteInput<'_>,
    page_marker: PageMarkerPlacement,
) -> Result<Note, AppError> {
    let explicit_color = input.icon_color.map(NoteIconColor::parse).transpose()?;
    let (icon, icon_color) = match input.icon {
        Some(raw) => (Some(NoteIcon::parse(raw)?), explicit_color),
        None => {
            let (random_icon, random_color) = random_note_icon();
            (Some(random_icon), explicit_color.or(Some(random_color)))
        }
    };
    let new_note = NewNote {
        title: NoteTitle::parse_or_default(input.title)?,
        content: MarkdownContent::parse(input.content.unwrap_or_default())?,
        group_id: parse_optional_group(input.group_id)?,
        parent_id: parse_optional_note(input.parent_id)?,
        page_marker,
        icon,
        icon_color,
        now: now_millis(),
    };
    match repository.create(new_note)? {
        CreateNoteOutcome::Created(note) => Ok(*note),
        CreateNoteOutcome::GroupNotFound => Err(group_not_found()),
        CreateNoteOutcome::ParentNotFound => Err(parent_not_found()),
    }
}

pub fn update_note(
    repository: &dyn NoteRepository,
    input: UpdateNoteInput<'_>,
) -> Result<Note, AppError> {
    let id = NoteId::parse(input.note_id)?;
    let title = NoteTitle::parse(input.title)?;
    let content = MarkdownContent::parse(input.content)?;
    if input.expected_version < 1 {
        return Err(AppError::validation("The expected version is not valid."));
    }
    match repository.update(&id, &title, &content, input.expected_version, now_millis())? {
        UpdateNoteOutcome::Updated(note) => Ok(*note),
        UpdateNoteOutcome::NotFound => Err(note_not_found()),
        UpdateNoteOutcome::VersionMismatch => Err(AppError::conflict(
            "The note was changed elsewhere. Reload it before saving again.",
        )),
    }
}

pub fn delete_note(repository: &dyn NoteRepository, note_id: &str) -> Result<(), AppError> {
    let id = NoteId::parse(note_id)?;
    if repository.delete(&id, now_millis())? {
        Ok(())
    } else {
        Err(note_not_found())
    }
}

pub fn move_note_to_group(
    repository: &dyn NoteRepository,
    note_id: &str,
    group_id: Option<&str>,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let group_id = parse_optional_group(group_id)?;
    match repository.move_to_group(&id, group_id.as_ref(), now_millis())? {
        MoveNoteOutcome::Moved(note) => Ok(*note),
        MoveNoteOutcome::NoteNotFound => Err(note_not_found()),
        MoveNoteOutcome::GroupNotFound => Err(group_not_found()),
    }
}

/// Places a top-level note before/after `anchor_note_id`, moving it into the
/// anchor's group when needed (contract §3.1). Child pages and database rows are
/// refused: they keep their own ordering.
pub fn reorder_note(
    repository: &dyn NoteRepository,
    note_id: &str,
    anchor_note_id: &str,
    placement: NotePlacement,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let anchor_id = NoteId::parse(anchor_note_id)?;
    if id == anchor_id {
        return Err(AppError::validation(
            "A note cannot be placed next to itself.",
        ));
    }
    match repository.reorder(&id, &anchor_id, placement)? {
        ReorderNoteOutcome::Reordered(note) => Ok(*note),
        ReorderNoteOutcome::NoteNotFound => Err(note_not_found()),
        ReorderNoteOutcome::AnchorNotFound => {
            Err(AppError::not_found("The anchor note does not exist."))
        }
        ReorderNoteOutcome::NotTopLevel => Err(AppError::validation(
            "Only top-level notes can be reordered.",
        )),
    }
}

/// Reparents an ordinary page under `parent_id` (`None` makes it top-level).
/// Database rows are refused; they move through the database use cases.
pub fn move_note_to_parent(
    repository: &dyn NoteRepository,
    note_id: &str,
    expected_version: i64,
    parent_id: Option<&str>,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let parent_id = parse_optional_note(parent_id)?;
    if expected_version < 1 {
        return Err(AppError::validation("The expected version is not valid."));
    }
    match repository.move_to_parent(&id, expected_version, parent_id.as_ref(), now_millis())? {
        MoveNoteToParentOutcome::Moved(note) => Ok(*note),
        MoveNoteToParentOutcome::NoteNotFound => Err(note_not_found()),
        MoveNoteToParentOutcome::VersionMismatch => Err(AppError::conflict(
            "The note was changed elsewhere. Reload it before saving again.",
        )),
        MoveNoteToParentOutcome::ParentNotFound => Err(parent_not_found()),
        MoveNoteToParentOutcome::IsDatabaseRow => Err(AppError::validation(
            "A database row moves with move_row_to_database or unlink_row.",
        )),
        MoveNoteToParentOutcome::IntoOwnDescendant => Err(AppError::validation(
            "A note cannot be moved into itself or into one of its descendants.",
        )),
    }
}

/// Pins a note to the top of the sidebar (contract §3.2). Idempotent: an
/// already pinned note keeps its first `pinned_at`. Metadata only: `version`
/// and `updated_at` never change, so it never conflicts with an editor's save.
pub fn pin_note(repository: &dyn NoteRepository, note_id: &str) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    repository
        .pin(&id, now_millis())?
        .ok_or_else(note_not_found)
}

/// Removes a note's pin (contract §3.2). Idempotent, metadata only.
pub fn unpin_note(repository: &dyn NoteRepository, note_id: &str) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    repository.unpin(&id)?.ok_or_else(note_not_found)
}

/// Sets or clears a note's icon and tint color (contract §3.3). Metadata only:
/// `version` and `updated_at` never change, so open editors never conflict.
pub fn set_note_icon(
    repository: &dyn NoteRepository,
    note_id: &str,
    icon: Option<&str>,
    icon_color: Option<&str>,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let icon = icon.map(NoteIcon::parse).transpose()?;
    let icon_color = icon_color.map(NoteIconColor::parse).transpose()?;
    repository
        .set_icon(&id, icon.as_ref(), icon_color)?
        .ok_or_else(note_not_found)
}

/// Titles of every note (oldest first) for link autocomplete and resolution.
pub fn list_note_titles(repository: &dyn NoteRepository) -> Result<Vec<NoteTitleEntry>, AppError> {
    repository.list_titles()
}

/// Note a `[[title]]` link opens, if any (contract §9.2).
pub fn resolve_note_link(
    repository: &dyn NoteRepository,
    title: &str,
) -> Result<Option<NoteId>, AppError> {
    let target = LinkTarget::parse(title)?;
    repository.resolve_key(&target.key())
}

/// Notes that link to `note_id`, newest updated first (contract §9.5).
pub fn get_backlinks(
    repository: &dyn NoteRepository,
    note_id: &str,
) -> Result<Vec<Backlink>, AppError> {
    let id = NoteId::parse(note_id)?;
    repository.backlinks(&id)?.ok_or_else(note_not_found)
}

/// Every note plus every distinct reference between notes (contract §9.5).
pub fn get_note_graph(repository: &dyn NoteRepository) -> Result<NoteGraph, AppError> {
    repository.graph()
}

/// Home statistics; `tz_offset_minutes` is minutes east of UTC (viewer's zone).
pub fn get_note_stats(
    repository: &dyn NoteRepository,
    tz_offset_minutes: i32,
) -> Result<NoteStats, AppError> {
    let offset = TimezoneOffset::parse(tz_offset_minutes)?;
    repository.stats(offset)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
    use crate::features::groups::service as group_service;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::domain::{DEFAULT_NOTE_TITLE, MAX_NOTE_CONTENT_BYTES};
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::sync::Arc;

    fn repositories() -> (SqliteNoteRepository, SqliteGroupRepository) {
        let db = Arc::new(Database::open_in_memory().expect("db"));
        (
            SqliteNoteRepository::new(db.clone()),
            SqliteGroupRepository::new(db),
        )
    }

    fn create_empty(repo: &SqliteNoteRepository) -> Note {
        create_note(
            repo,
            CreateNoteInput {
                title: None,
                content: None,
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("create")
    }

    #[test]
    fn create_defaults_title_and_starts_at_version_one() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        assert_eq!(note.title, DEFAULT_NOTE_TITLE);
        assert_eq!(note.content, "");
        assert_eq!(note.version, 1);
        assert_eq!(get_note(&notes, note.id.as_str()).expect("get"), note);
    }

    #[test]
    fn create_rejects_unknown_group_and_oversized_content() {
        let (notes, _) = repositories();
        let missing = GroupId::generate();
        let error = create_note(
            &notes,
            CreateNoteInput {
                title: Some("A"),
                content: None,
                group_id: Some(missing.as_str()),
                parent_id: None,
                ..Default::default()
            },
        )
        .expect_err("missing group");
        assert_eq!(error.code, ErrorCode::NotFound);

        let error = create_note(
            &notes,
            CreateNoteInput {
                title: Some("A"),
                content: Some("x".repeat(MAX_NOTE_CONTENT_BYTES + 1)),
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect_err("too big");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }

    #[test]
    fn update_bumps_version_and_detects_conflicts() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        let updated = update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "  Shopping ",
                content: "- milk".into(),
                expected_version: 1,
            },
        )
        .expect("update");
        assert_eq!(updated.version, 2);
        assert_eq!(updated.title, "Shopping");

        let stale = update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "Other",
                content: "stale".into(),
                expected_version: 1,
            },
        )
        .expect_err("stale write");
        assert_eq!(stale.code, ErrorCode::Conflict);
        assert_eq!(
            get_note(&notes, note.id.as_str()).expect("get").content,
            "- milk"
        );
    }

    #[test]
    fn update_validates_title_and_existence() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        let blank = update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "   ",
                content: String::new(),
                expected_version: 1,
            },
        )
        .expect_err("blank title");
        assert_eq!(blank.code, ErrorCode::ValidationFailed);

        let missing = NoteId::generate();
        let error = update_note(
            &notes,
            UpdateNoteInput {
                note_id: missing.as_str(),
                title: "A",
                content: String::new(),
                expected_version: 1,
            },
        )
        .expect_err("missing");
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    #[test]
    fn delete_removes_note_and_reports_missing() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        delete_note(&notes, note.id.as_str()).expect("delete");
        assert_eq!(
            get_note(&notes, note.id.as_str()).expect_err("gone").code,
            ErrorCode::NotFound
        );
        assert_eq!(
            delete_note(&notes, note.id.as_str())
                .expect_err("again")
                .code,
            ErrorCode::NotFound
        );
        assert_eq!(
            get_note(&notes, "../etc/passwd").expect_err("invalid").code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn move_to_group_keeps_version_and_deleting_group_ungroups_notes() {
        let (notes, groups) = repositories();
        let group = group_service::create_group(&groups, "Work").expect("group");
        let note = create_empty(&notes);
        let moved =
            move_note_to_group(&notes, note.id.as_str(), Some(group.id.as_str())).expect("move");
        assert_eq!(moved.group_id.as_ref(), Some(&group.id));
        assert_eq!(moved.version, note.version);

        let missing = GroupId::generate();
        assert_eq!(
            move_note_to_group(&notes, note.id.as_str(), Some(missing.as_str()))
                .expect_err("missing group")
                .code,
            ErrorCode::NotFound
        );

        group_service::delete_group(&groups, group.id.as_str()).expect("delete group");
        assert_eq!(
            get_note(&notes, note.id.as_str()).expect("get").group_id,
            None
        );
    }

    fn create_in(repo: &SqliteNoteRepository, title: &str, group_id: Option<&str>) -> Note {
        create_note(
            repo,
            CreateNoteInput {
                title: Some(title),
                content: None,
                group_id,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("create")
    }

    /// Titles of the top-level notes of a group, in manual order.
    fn group_order(repo: &SqliteNoteRepository, group_id: Option<&GroupId>) -> Vec<String> {
        let mut notes: Vec<NoteSummary> = list_notes(repo)
            .expect("list")
            .into_iter()
            .filter(|note| {
                note.group_id.as_ref() == group_id
                    && note.parent_id.is_none()
                    && note.database_id.is_none()
            })
            .collect();
        notes.sort_by_key(|note| note.position);
        notes.into_iter().map(|note| note.title).collect()
    }

    #[test]
    fn new_and_moved_notes_go_to_the_top_of_their_group() {
        let (notes, groups) = repositories();
        let group = group_service::create_group(&groups, "Work").expect("group");
        let gid = Some(group.id.as_str());
        create_in(&notes, "A", gid);
        create_in(&notes, "B", gid);
        let loose = create_in(&notes, "Loose", None);
        assert_eq!(group_order(&notes, Some(&group.id)), vec!["B", "A"]);

        move_note_to_group(&notes, loose.id.as_str(), gid).expect("move");
        assert_eq!(
            group_order(&notes, Some(&group.id)),
            vec!["Loose", "B", "A"]
        );
    }

    #[test]
    fn editing_a_note_keeps_its_place() {
        let (notes, _) = repositories();
        let a = create_in(&notes, "A", None);
        create_in(&notes, "B", None);
        update_note(
            &notes,
            UpdateNoteInput {
                note_id: a.id.as_str(),
                title: "A",
                content: "edited".into(),
                expected_version: a.version,
            },
        )
        .expect("update");
        assert_eq!(group_order(&notes, None), vec!["B", "A"]);
    }

    #[test]
    fn reorder_places_before_or_after_without_bumping_version_or_timestamp() {
        let (notes, _) = repositories();
        let a = create_in(&notes, "A", None);
        let b = create_in(&notes, "B", None);
        let c = create_in(&notes, "C", None);
        assert_eq!(group_order(&notes, None), vec!["C", "B", "A"]);

        let moved = reorder_note(&notes, c.id.as_str(), a.id.as_str(), NotePlacement::After)
            .expect("after");
        assert_eq!(group_order(&notes, None), vec!["B", "A", "C"]);
        assert_eq!(moved.version, c.version);
        assert_eq!(moved.updated_at, c.updated_at);

        reorder_note(&notes, a.id.as_str(), b.id.as_str(), NotePlacement::Before).expect("before");
        assert_eq!(group_order(&notes, None), vec!["A", "B", "C"]);
    }

    #[test]
    fn reorder_across_groups_adopts_the_anchor_group() {
        let (notes, groups) = repositories();
        let group = group_service::create_group(&groups, "Work").expect("group");
        let x = create_in(&notes, "X", Some(group.id.as_str()));
        let y = create_in(&notes, "Y", Some(group.id.as_str()));
        let loose = create_in(&notes, "Loose", None);

        let moved = reorder_note(
            &notes,
            loose.id.as_str(),
            y.id.as_str(),
            NotePlacement::After,
        )
        .expect("reorder");
        assert_eq!(moved.group_id.as_ref(), Some(&group.id));
        assert_eq!(moved.updated_at, loose.updated_at);
        assert_eq!(
            group_order(&notes, Some(&group.id)),
            vec!["Y", "Loose", "X"]
        );
        assert!(group_order(&notes, None).is_empty());

        reorder_note(
            &notes,
            x.id.as_str(),
            loose.id.as_str(),
            NotePlacement::Before,
        )
        .expect("reorder");
        assert_eq!(
            group_order(&notes, Some(&group.id)),
            vec!["Y", "X", "Loose"]
        );
    }

    #[test]
    fn reorder_rejects_invalid_targets() {
        let (notes, _) = repositories();
        let a = create_in(&notes, "A", None);
        let b = create_in(&notes, "B", None);
        let child = create_note(
            &notes,
            CreateNoteInput {
                title: Some("Child"),
                content: None,
                group_id: None,
                parent_id: Some(a.id.as_str()),
                ..Default::default()
            },
        )
        .expect("child");
        let code = |note: &str, anchor: &str| {
            reorder_note(&notes, note, anchor, NotePlacement::Before)
                .expect_err("rejected")
                .code
        };
        let missing = NoteId::generate();
        assert_eq!(
            code(a.id.as_str(), a.id.as_str()),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code("not-a-uuid", b.id.as_str()),
            ErrorCode::ValidationFailed
        );
        assert_eq!(code(missing.as_str(), b.id.as_str()), ErrorCode::NotFound);
        assert_eq!(code(a.id.as_str(), missing.as_str()), ErrorCode::NotFound);
        assert_eq!(
            code(child.id.as_str(), b.id.as_str()),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(b.id.as_str(), child.id.as_str()),
            ErrorCode::ValidationFailed
        );
        assert_eq!(group_order(&notes, None), vec!["B", "A"]);
    }

    #[test]
    fn search_matches_title_or_content_with_literal_wildcards() {
        let (notes, _) = repositories();
        for (title, content) in [("Groceries", "milk"), ("Plan", "100% done"), ("Other", "x")] {
            create_note(
                &notes,
                CreateNoteInput {
                    title: Some(title),
                    content: Some(content.into()),
                    group_id: None,
                    parent_id: None,
                    ..Default::default()
                },
            )
            .expect("create");
        }
        let titles = |query: &str| -> Vec<String> {
            search_notes(&notes, query)
                .expect("search")
                .into_iter()
                .map(|n| n.title)
                .collect()
        };
        assert_eq!(titles("grocer"), vec!["Groceries"]);
        assert_eq!(titles("MILK"), vec!["Groceries"]);
        assert_eq!(titles("0%"), vec!["Plan"]);
        assert_eq!(titles("%"), vec!["Plan"]);
        assert_eq!(titles("   ").len(), 3);
    }

    fn create_titled(repo: &SqliteNoteRepository, title: &str, content: &str) -> Note {
        create_note(
            repo,
            CreateNoteInput {
                title: Some(title),
                content: Some(content.into()),
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("create")
    }

    fn rename(repo: &SqliteNoteRepository, note: &Note, title: &str) -> Note {
        update_note(
            repo,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title,
                content: note.content.clone(),
                expected_version: note.version,
            },
        )
        .expect("rename")
    }

    fn reload(repo: &SqliteNoteRepository, note: &Note) -> Note {
        get_note(repo, note.id.as_str()).expect("get")
    }

    fn tick() {
        std::thread::sleep(std::time::Duration::from_millis(3));
    }

    #[test]
    fn rename_rewrites_resolved_links_in_other_notes_only() {
        let (notes, _) = repositories();
        let target = create_titled(&notes, "Project", "self [[Project]]");
        tick();
        let linking = create_titled(
            &notes,
            "Daily",
            "See [[project|the plan]] and [[Project]] but `[[Project]]` stays.",
        );
        let unrelated = create_titled(&notes, "Other", "[[Elsewhere]]");

        let renamed = rename(&notes, &target, "Roadmap 2025");
        assert_eq!(renamed.version, 2);

        let linking_after = reload(&notes, &linking);
        assert_eq!(
            linking_after.content,
            "See [[Roadmap 2025|the plan]] and [[Roadmap 2025]] but `[[Project]]` stays."
        );
        assert_eq!(linking_after.version, linking.version + 1);
        assert!(linking_after.updated_at >= renamed.updated_at);
        // The renamed note's own content is never rewritten by the server.
        assert_eq!(reload(&notes, &target).content, "self [[Project]]");
        assert_eq!(reload(&notes, &unrelated), unrelated);

        // The index follows: the backlink is found under the new title.
        let backlinks = get_backlinks(&notes, target.id.as_str()).expect("backlinks");
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].source.id, linking.id);
        assert_eq!(backlinks[0].link_count, 2);

        // A stale editor of the rewritten note now gets the normal conflict.
        let stale = update_note(
            &notes,
            UpdateNoteInput {
                note_id: linking.id.as_str(),
                title: "Daily",
                content: "stale".into(),
                expected_version: linking.version,
            },
        )
        .expect_err("stale");
        assert_eq!(stale.code, ErrorCode::Conflict);
    }

    #[test]
    fn rename_skips_links_resolving_to_another_note() {
        let (notes, _) = repositories();
        let older = create_titled(&notes, "Ideas", "");
        tick();
        let newer = create_titled(&notes, "ideas", "");
        tick();
        let linking = create_titled(&notes, "Links", "[[Ideas]]");

        // `[[Ideas]]` resolves to the older note, so renaming the newer one
        // must not touch it.
        rename(&notes, &newer, "Brainstorm");
        assert_eq!(reload(&notes, &linking), linking);
        assert_eq!(
            resolve_note_link(&notes, " IDEAS ").expect("resolve"),
            Some(older.id.clone())
        );

        // Renaming into a key that an older note owns would hand the links
        // over to that note: nothing is rewritten.
        let other = create_titled(&notes, "Draft", "");
        tick();
        let linking_draft = create_titled(&notes, "More", "[[Draft]]");
        rename(&notes, &other, "Ideas");
        assert_eq!(reload(&notes, &linking_draft), linking_draft);

        // Case-only renames keep the key and rewrite nothing.
        let solo = create_titled(&notes, "Solo", "");
        let linking_solo = create_titled(&notes, "Ref", "[[Solo]]");
        rename(&notes, &solo, "SOLO");
        assert_eq!(reload(&notes, &linking_solo), linking_solo);

        // Titles with link syntax can never be targets.
        let piped = create_titled(&notes, "Piped", "");
        let linking_piped = create_titled(&notes, "Ref 2", "[[Piped]]");
        rename(&notes, &piped, "A|B");
        assert_eq!(reload(&notes, &linking_piped), linking_piped);
    }

    #[test]
    fn rename_rolls_back_entirely_when_the_update_fails() {
        let (notes, _) = repositories();
        let target = create_titled(&notes, "Alpha", "");
        let linking = create_titled(&notes, "Beta", "[[Alpha]]");
        let error = update_note(
            &notes,
            UpdateNoteInput {
                note_id: target.id.as_str(),
                title: "Gamma",
                content: String::new(),
                expected_version: 99,
            },
        )
        .expect_err("conflict");
        assert_eq!(error.code, ErrorCode::Conflict);
        assert_eq!(reload(&notes, &linking), linking);
        assert_eq!(reload(&notes, &target), target);
    }

    #[test]
    fn backlinks_and_graph_resolve_at_query_time() {
        let (notes, _) = repositories();
        let alpha = create_titled(&notes, "Alpha", "[[Beta]] [[Ghost|boo]] [[Alpha]] [[beta]]");
        tick();
        let beta = create_titled(&notes, "Beta", "Back to [[alpha]].");
        tick();
        let lonely = create_titled(&notes, "Lonely", "");

        let backlinks = get_backlinks(&notes, beta.id.as_str()).expect("backlinks");
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].source.id, alpha.id);
        assert_eq!(backlinks[0].link_count, 2);
        assert!(backlinks[0].snippet.contains("[[Beta]]"));
        assert!(
            get_backlinks(&notes, lonely.id.as_str())
                .expect("none")
                .is_empty()
        );
        assert_eq!(
            get_backlinks(&notes, NoteId::generate().as_str())
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );

        let graph = get_note_graph(&notes).expect("graph");
        assert_eq!(graph.notes.len(), 3);
        let edges: Vec<(String, Option<String>, String)> = graph
            .links
            .iter()
            .map(|link| {
                (
                    link.source_id.as_str().to_owned(),
                    link.target_id.as_ref().map(|id| id.as_str().to_owned()),
                    link.target_title.clone(),
                )
            })
            .collect();
        // Deduplicated per (source, key); the self-link is dropped.
        assert_eq!(edges.len(), 3);
        assert!(edges.contains(&(
            alpha.id.as_str().into(),
            Some(beta.id.as_str().into()),
            "Beta".into()
        )));
        assert!(edges.contains(&(alpha.id.as_str().into(), None, "Ghost".into())));
        assert!(edges.contains(&(
            beta.id.as_str().into(),
            Some(alpha.id.as_str().into()),
            "alpha".into()
        )));

        // Creating the ghost's note resolves it; deleting a note unresolves.
        let ghost = create_titled(&notes, "ghost", "");
        let graph = get_note_graph(&notes).expect("graph");
        assert!(
            graph
                .links
                .iter()
                .any(|link| link.target_id.as_ref() == Some(&ghost.id))
        );
        delete_note(&notes, beta.id.as_str()).expect("delete");
        let graph = get_note_graph(&notes).expect("graph");
        assert!(
            graph
                .links
                .iter()
                .any(|link| link.target_key == "beta" && link.target_id.is_none())
        );
        assert!(graph.links.iter().all(|link| link.source_id != beta.id));
    }

    #[test]
    fn titles_and_link_resolution() {
        let (notes, _) = repositories();
        let first = create_titled(&notes, "Same", "");
        tick();
        create_titled(&notes, "same", "");
        let titles = list_note_titles(&notes).expect("titles");
        assert_eq!(titles.len(), 2);
        assert_eq!(titles[0].id, first.id);
        assert_eq!(
            resolve_note_link(&notes, "SAME").expect("resolve"),
            Some(first.id)
        );
        assert_eq!(resolve_note_link(&notes, "nothing").expect("resolve"), None);
        assert_eq!(
            resolve_note_link(&notes, "  ").expect_err("blank").code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn link_index_is_capped_but_content_is_kept() {
        let (notes, _) = repositories();
        let content = (0..1010)
            .map(|i| format!("[[N{i}]]"))
            .collect::<Vec<_>>()
            .join(" ");
        let note = create_titled(&notes, "Many", &content);
        assert_eq!(note.content, content);
        let graph = get_note_graph(&notes).expect("graph");
        assert_eq!(
            graph.links.len(),
            crate::features::notes::links::MAX_LINKS_PER_NOTE
        );
    }

    #[test]
    fn list_orders_by_updated_at_desc() {
        let (notes, _) = repositories();
        let first = create_empty(&notes);
        std::thread::sleep(std::time::Duration::from_millis(5));
        let second = create_empty(&notes);
        let ids: Vec<_> = list_notes(&notes)
            .expect("list")
            .into_iter()
            .map(|n| n.id)
            .collect();
        assert_eq!(ids, vec![second.id.clone(), first.id.clone()]);

        std::thread::sleep(std::time::Duration::from_millis(5));
        update_note(
            &notes,
            UpdateNoteInput {
                note_id: first.id.as_str(),
                title: "First",
                content: String::new(),
                expected_version: 1,
            },
        )
        .expect("update");
        let ids: Vec<_> = list_notes(&notes)
            .expect("list")
            .into_iter()
            .map(|n| n.id)
            .collect();
        assert_eq!(ids, vec![first.id, second.id]);
    }

    fn set_created_at(db: &Database, note: &Note, created_at: i64) {
        db.with_connection(|conn| {
            conn.execute(
                "UPDATE notes SET created_at = ?2 WHERE id = ?1",
                rusqlite::params![note.id.as_str(), created_at],
            )?;
            Ok(())
        })
        .expect("set created_at");
    }

    #[test]
    fn stats_bucket_by_local_day_and_skip_deleted_notes() {
        let db = Arc::new(Database::open_in_memory().expect("db"));
        let notes = SqliteNoteRepository::new(db.clone());
        let groups = SqliteGroupRepository::new(db.clone());
        group_service::create_group(&groups, "Work").expect("group");

        // 2026-10-12T23:30:00Z and 2026-10-13T00:30:00Z.
        let late = 1_791_847_800_000;
        let early = late + 3_600_000;
        let a = create_titled(&notes, "A", "[[B]] [[b]] [[Ghost]]");
        let b = create_titled(&notes, "B", "[[A]]");
        let c = create_titled(&notes, "C", "");
        let d = create_titled(&notes, "D", "");
        set_created_at(&db, &a, late);
        set_created_at(&db, &b, early);
        set_created_at(&db, &c, early + 60_000);
        set_created_at(&db, &d, early);
        delete_note(&notes, d.id.as_str()).expect("delete");

        let utc = get_note_stats(&notes, 0).expect("utc");
        assert_eq!(utc.total_notes, 3);
        assert_eq!(utc.total_groups, 1);
        // A→b (once, keys are normalized), A→ghost, B→a.
        assert_eq!(utc.total_links, 3);
        let days = |stats: &NoteStats| -> Vec<(String, i64)> {
            stats
                .daily_counts
                .iter()
                .map(|entry| (entry.day.clone(), entry.count))
                .collect()
        };
        assert_eq!(
            days(&utc),
            vec![("2026-10-12".into(), 1), ("2026-10-13".into(), 2)]
        );

        // UTC-05:00: everything is still the 12th locally.
        let new_york = get_note_stats(&notes, -300).expect("est");
        assert_eq!(days(&new_york), vec![("2026-10-12".into(), 3)]);

        // UTC+01:00: everything is already the 13th locally.
        let paris = get_note_stats(&notes, 60).expect("cet");
        assert_eq!(days(&paris), vec![("2026-10-13".into(), 3)]);
    }

    #[test]
    fn stats_validate_the_offset_and_handle_an_empty_database() {
        let (notes, _) = repositories();
        let empty = get_note_stats(&notes, 0).expect("empty");
        assert_eq!(
            (empty.total_notes, empty.total_groups, empty.total_links),
            (0, 0, 0)
        );
        assert!(empty.daily_counts.is_empty());
        for invalid in [-721, 841, i32::MIN, i32::MAX] {
            assert_eq!(
                get_note_stats(&notes, invalid).expect_err("invalid").code,
                ErrorCode::ValidationFailed
            );
        }
    }

    fn create_under(
        notes: &SqliteNoteRepository,
        title: &str,
        parent: Option<&Note>,
    ) -> Result<Note, AppError> {
        create_note(
            notes,
            CreateNoteInput {
                title: Some(title),
                content: None,
                group_id: None,
                parent_id: parent.map(|note| note.id.as_str()),
                ..Default::default()
            },
        )
    }

    #[test]
    fn create_accepts_a_parent_and_rejects_an_unknown_one() {
        let (notes, _) = repositories();
        let host = create_under(&notes, "Host", None).expect("host");
        let child = create_under(&notes, "Child", Some(&host)).expect("child");
        assert_eq!(child.parent_id.as_ref(), Some(&host.id));
        assert_eq!(child.database_id, None);
        assert_eq!(host.parent_id, None);
        let listed = list_notes(&notes).expect("list");
        let listed_child = listed
            .iter()
            .find(|summary| summary.id == child.id)
            .expect("child listed");
        assert_eq!(listed_child.parent_id.as_ref(), Some(&host.id));

        let missing = NoteId::generate();
        let error = create_note(
            &notes,
            CreateNoteInput {
                title: Some("Orphan"),
                content: None,
                group_id: None,
                parent_id: Some(missing.as_str()),
                ..Default::default()
            },
        )
        .expect_err("unknown parent");
        assert_eq!(error.code, ErrorCode::NotFound);
    }

    #[test]
    fn move_to_parent_reparents_and_bumps_version() {
        let (notes, _) = repositories();
        let a = create_under(&notes, "A", None).expect("a");
        let b = create_under(&notes, "B", None).expect("b");
        let moved =
            move_note_to_parent(&notes, b.id.as_str(), 1, Some(a.id.as_str())).expect("move");
        assert_eq!(moved.parent_id.as_ref(), Some(&a.id));
        assert_eq!(moved.version, 2);
        let detached = move_note_to_parent(&notes, b.id.as_str(), 2, None).expect("detach");
        assert_eq!(detached.parent_id, None);
        assert_eq!(detached.version, 3);
    }

    #[test]
    fn move_to_parent_rejects_cycles_self_and_stale_versions() {
        let (notes, _) = repositories();
        let root = create_under(&notes, "Root", None).expect("root");
        let mid = create_under(&notes, "Mid", Some(&root)).expect("mid");
        let leaf = create_under(&notes, "Leaf", Some(&mid)).expect("leaf");
        // Creating `mid` wrote its page marker into `root` (version 2).
        let root_version = get_note(&notes, root.id.as_str()).expect("root").version;

        let to_self = move_note_to_parent(
            &notes,
            root.id.as_str(),
            root_version,
            Some(root.id.as_str()),
        );
        assert_eq!(to_self.expect_err("self").code, ErrorCode::ValidationFailed);
        let cycle = move_note_to_parent(
            &notes,
            root.id.as_str(),
            root_version,
            Some(leaf.id.as_str()),
        );
        assert_eq!(cycle.expect_err("cycle").code, ErrorCode::ValidationFailed);

        let stale = move_note_to_parent(&notes, leaf.id.as_str(), 9, None);
        assert_eq!(stale.expect_err("stale").code, ErrorCode::Conflict);
        let missing_parent = move_note_to_parent(
            &notes,
            leaf.id.as_str(),
            1,
            Some(NoteId::generate().as_str()),
        );
        assert_eq!(
            missing_parent.expect_err("missing").code,
            ErrorCode::NotFound
        );
        assert_eq!(
            get_note(&notes, root.id.as_str()).expect("root").version,
            root_version
        );
    }

    #[test]
    fn move_to_parent_refuses_database_rows() {
        use crate::features::databases::adapters::sqlite::SqliteDatabaseRepository;
        use crate::features::databases::service as database_service;

        let db = Arc::new(Database::open_in_memory().expect("db"));
        let notes = SqliteNoteRepository::new(db.clone());
        let databases = SqliteDatabaseRepository::new(db);
        let host = create_under(&notes, "Host", None).expect("host");
        let other = create_under(&notes, "Other", None).expect("other");
        let database =
            database_service::create_database(&databases, host.id.as_str(), "Tasks", vec![])
                .expect("database");
        let row = database_service::create_database_row(
            &databases,
            database.id.as_str(),
            Some("Row"),
            None,
        )
        .expect("row");

        let error = move_note_to_parent(
            &notes,
            row.id.as_str(),
            row.version,
            Some(other.id.as_str()),
        )
        .expect_err("row");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
        assert_eq!(
            get_note(&notes, row.id.as_str()).expect("row").parent_id,
            row.parent_id
        );
    }

    fn marker(note: &Note) -> String {
        crate::features::notes::page_markers::page_marker(note.id.as_str())
    }

    fn create_with_content(notes: &SqliteNoteRepository, title: &str, content: &str) -> Note {
        create_note(
            notes,
            CreateNoteInput {
                title: Some(title),
                content: Some(content.into()),
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("create")
    }

    fn create_inserted_by_caller(notes: &SqliteNoteRepository, parent: &Note) -> Note {
        create_note_with_marker(
            notes,
            CreateNoteInput {
                title: None,
                content: None,
                group_id: None,
                parent_id: Some(parent.id.as_str()),
                ..Default::default()
            },
            PageMarkerPlacement::InsertedByCaller,
        )
        .expect("child")
    }

    #[test]
    fn creating_a_child_appends_its_marker_to_the_parent() {
        let (notes, _) = repositories();
        let host = create_with_content(&notes, "Host", "Intro");
        tick();
        let child = create_under(&notes, "Child", Some(&host)).expect("child");
        let host_after = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_after.content, format!("Intro\n\n{}", marker(&child)));
        assert_eq!(host_after.version, host.version + 1);
        assert!(host_after.updated_at > host.updated_at);
        // The child itself is untouched by the sync.
        assert_eq!(child.version, 1);
        assert_eq!(child.content, "");
        // A top-level note touches nobody.
        assert_eq!(create_under(&notes, "Top", None).expect("top").version, 1);
    }

    #[test]
    fn a_caller_inserted_marker_leaves_the_parent_unchanged() {
        let (notes, _) = repositories();
        let host = create_with_content(&notes, "Host", "Intro");
        let child = create_inserted_by_caller(&notes, &host);
        assert_eq!(child.title, DEFAULT_NOTE_TITLE);
        assert_eq!(child.parent_id.as_ref(), Some(&host.id));
        let host_after = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_after.content, "Intro");
        assert_eq!(host_after.version, host.version);
    }

    #[test]
    fn moving_a_page_moves_its_marker_between_parents() {
        let (notes, _) = repositories();
        let first = create_with_content(&notes, "First", "One");
        let second = create_with_content(&notes, "Second", "Two");
        let child = create_under(&notes, "Child", Some(&first)).expect("child");
        let first_before = get_note(&notes, first.id.as_str()).expect("first");
        assert!(first_before.content.contains(&marker(&child)));

        let moved = move_note_to_parent(
            &notes,
            child.id.as_str(),
            child.version,
            Some(second.id.as_str()),
        )
        .expect("move");
        let first_after = get_note(&notes, first.id.as_str()).expect("first");
        let second_after = get_note(&notes, second.id.as_str()).expect("second");
        assert_eq!(first_after.content, "One");
        assert_eq!(first_after.version, first_before.version + 1);
        assert_eq!(second_after.content, format!("Two\n\n{}", marker(&child)));
        assert_eq!(second_after.version, second.version + 1);

        // To top level: the marker leaves and goes nowhere.
        move_note_to_parent(&notes, child.id.as_str(), moved.version, None).expect("detach");
        let second_detached = get_note(&notes, second.id.as_str()).expect("second");
        assert_eq!(second_detached.content, "Two");
        assert_eq!(second_detached.version, second_after.version + 1);
        assert_eq!(
            get_note(&notes, first.id.as_str()).expect("first").version,
            first_after.version
        );
    }

    #[test]
    fn moving_a_page_without_a_marker_only_adds_one_to_the_new_parent() {
        let (notes, _) = repositories();
        let old_parent = create_with_content(&notes, "Old", "Old body");
        let new_parent = create_with_content(&notes, "New", "");
        let child = create_inserted_by_caller(&notes, &old_parent);
        move_note_to_parent(&notes, child.id.as_str(), 1, Some(new_parent.id.as_str()))
            .expect("move");
        let old_after = get_note(&notes, old_parent.id.as_str()).expect("old");
        assert_eq!(old_after.version, old_parent.version);
        assert_eq!(
            get_note(&notes, new_parent.id.as_str())
                .expect("new")
                .content,
            marker(&child)
        );
    }

    #[test]
    fn a_failed_move_leaves_both_parents_unchanged() {
        let (notes, _) = repositories();
        let first = create_with_content(&notes, "First", "One");
        let second = create_with_content(&notes, "Second", "Two");
        let child = create_under(&notes, "Child", Some(&first)).expect("child");
        let first_before = get_note(&notes, first.id.as_str()).expect("first");
        let stale = move_note_to_parent(&notes, child.id.as_str(), 9, Some(second.id.as_str()));
        assert_eq!(stale.expect_err("stale").code, ErrorCode::Conflict);
        assert_eq!(
            get_note(&notes, first.id.as_str()).expect("first").version,
            first_before.version
        );
        assert_eq!(
            get_note(&notes, second.id.as_str())
                .expect("second")
                .content,
            "Two"
        );
    }

    #[test]
    fn deleting_a_page_removes_its_marker_from_the_parent() {
        let (notes, _) = repositories();
        let host = create_with_content(&notes, "Host", "Intro");
        let child = create_under(&notes, "Child", Some(&host)).expect("child");
        let grandchild = create_under(&notes, "Grandchild", Some(&child)).expect("grandchild");
        let sibling = create_under(&notes, "Sibling", Some(&host)).expect("sibling");
        let host_before = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(
            host_before.content,
            format!("Intro\n\n{}\n\n{}", marker(&child), marker(&sibling))
        );

        delete_note(&notes, child.id.as_str()).expect("delete");
        let host_after = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_after.content, format!("Intro\n\n{}", marker(&sibling)));
        assert_eq!(host_after.version, host_before.version + 1);
        // The cascade removed the subtree.
        assert_eq!(
            get_note(&notes, grandchild.id.as_str())
                .expect_err("grandchild")
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn deleting_a_page_whose_marker_is_gone_keeps_the_parent_version() {
        let (notes, _) = repositories();
        let host = create_with_content(&notes, "Host", "Intro");
        let child = create_under(&notes, "Child", Some(&host)).expect("child");
        let host_now = get_note(&notes, host.id.as_str()).expect("host");
        // The editor saves the parent without the block before deleting.
        let saved = update_note(
            &notes,
            UpdateNoteInput {
                note_id: host.id.as_str(),
                title: "Host",
                content: "Intro".into(),
                expected_version: host_now.version,
            },
        )
        .expect("save");
        delete_note(&notes, child.id.as_str()).expect("delete");
        let host_after = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_after.version, saved.version);
        assert_eq!(host_after.content, "Intro");
    }

    #[test]
    fn a_parent_at_the_content_limit_keeps_its_content() {
        let (notes, _) = repositories();
        let full = "x".repeat(MAX_NOTE_CONTENT_BYTES);
        let host = create_with_content(&notes, "Host", &full);
        let child = create_under(&notes, "Child", Some(&host)).expect("child is still created");
        assert_eq!(child.parent_id.as_ref(), Some(&host.id));
        let host_after = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_after.version, host.version);
        assert_eq!(host_after.content.len(), MAX_NOTE_CONTENT_BYTES);
    }

    #[test]
    fn database_rows_never_get_page_markers() {
        use crate::features::databases::adapters::sqlite::SqliteDatabaseRepository;
        use crate::features::databases::service as database_service;

        let db = Arc::new(Database::open_in_memory().expect("db"));
        let notes = SqliteNoteRepository::new(db.clone());
        let databases = SqliteDatabaseRepository::new(db);
        let host = create_with_content(&notes, "Host", "Intro");
        let database =
            database_service::create_database(&databases, host.id.as_str(), "Tasks", vec![])
                .expect("database");
        let host_with_database = get_note(&notes, host.id.as_str()).expect("host");
        let row = database_service::create_database_row(
            &databases,
            database.id.as_str(),
            Some("Row"),
            None,
        )
        .expect("row");
        let host_with_row = get_note(&notes, host.id.as_str()).expect("host");
        assert_eq!(host_with_row.content, host_with_database.content);
        delete_note(&notes, row.id.as_str()).expect("delete row");
        assert_eq!(
            get_note(&notes, host.id.as_str()).expect("host").version,
            host_with_row.version
        );
    }

    #[test]
    fn deleting_a_parent_cascades_to_its_children() {
        let (notes, _) = repositories();
        let host = create_under(&notes, "Host", None).expect("host");
        let child = create_under(&notes, "Child", Some(&host)).expect("child");
        let grandchild = create_under(&notes, "Grandchild", Some(&child)).expect("grandchild");
        delete_note(&notes, host.id.as_str()).expect("delete");
        assert!(get_note(&notes, child.id.as_str()).is_err());
        assert!(get_note(&notes, grandchild.id.as_str()).is_err());
    }

    #[test]
    fn pin_is_idempotent_metadata_that_keeps_version_and_updated_at() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        assert_eq!(note.pinned_at, None);

        let pinned = pin_note(&notes, note.id.as_str()).expect("pin");
        let pinned_at = pinned.pinned_at.expect("pinned");
        assert!(pinned_at >= note.created_at);
        assert_eq!(
            (pinned.version, pinned.updated_at),
            (note.version, note.updated_at)
        );

        // Pinning again keeps the first pin time.
        std::thread::sleep(std::time::Duration::from_millis(2));
        let again = pin_note(&notes, note.id.as_str()).expect("pin again");
        assert_eq!(again.pinned_at, Some(pinned_at));
        assert_eq!(again.version, note.version);

        let listed = list_notes(&notes).expect("list");
        assert_eq!(listed[0].pinned_at, Some(pinned_at));
        assert_eq!(listed[0].updated_at, note.updated_at);

        let unpinned = unpin_note(&notes, note.id.as_str()).expect("unpin");
        assert_eq!(unpinned.pinned_at, None);
        assert_eq!(
            (unpinned.version, unpinned.updated_at),
            (note.version, note.updated_at)
        );
        let again = unpin_note(&notes, note.id.as_str()).expect("unpin again");
        assert_eq!(again.pinned_at, None);
    }

    #[test]
    fn pinning_never_conflicts_with_an_editor_save() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        pin_note(&notes, note.id.as_str()).expect("pin");
        // The editor still holds version 1: its save must go through.
        let saved = update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "Draft",
                content: "text".into(),
                expected_version: note.version,
            },
        )
        .expect("save after pin");
        assert_eq!(saved.version, note.version + 1);
        assert!(saved.pinned_at.is_some(), "a save keeps the pin");
        unpin_note(&notes, note.id.as_str()).expect("unpin");
        update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "Draft",
                content: "more".into(),
                expected_version: saved.version,
            },
        )
        .expect("save after unpin");
    }

    #[test]
    fn pin_and_unpin_validate_the_id_and_require_an_existing_note() {
        let (notes, _) = repositories();
        for result in [pin_note(&notes, "nope"), unpin_note(&notes, "nope")] {
            assert_eq!(
                result.expect_err("bad id").code,
                ErrorCode::ValidationFailed
            );
        }
        let missing = NoteId::generate();
        for result in [
            pin_note(&notes, missing.as_str()),
            unpin_note(&notes, missing.as_str()),
        ] {
            assert_eq!(result.expect_err("missing").code, ErrorCode::NotFound);
        }
    }

    #[test]
    fn deleting_a_note_removes_its_pin() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        let other = create_empty(&notes);
        pin_note(&notes, note.id.as_str()).expect("pin");
        pin_note(&notes, other.id.as_str()).expect("pin other");
        delete_note(&notes, note.id.as_str()).expect("delete");

        let pinned: Vec<NoteId> = list_notes(&notes)
            .expect("list")
            .into_iter()
            .filter(|summary| summary.pinned_at.is_some())
            .map(|summary| summary.id)
            .collect();
        assert_eq!(pinned, vec![other.id.clone()]);
        assert_eq!(
            pin_note(&notes, note.id.as_str())
                .expect_err("deleted")
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn creating_a_note_assigns_a_random_icon_unless_explicitly_given() {
        let (notes, _) = repositories();
        let auto_note = create_empty(&notes);
        let auto_icon = auto_note.icon.as_deref().expect("random icon");
        let auto_color = auto_note.icon_color.as_deref().expect("random color");
        assert!(super::super::domain::DEFAULT_RANDOM_NOTE_ICONS.contains(&auto_icon));
        assert!(super::super::domain::RANDOM_NOTE_ICON_COLOR_NAMES.contains(&auto_color));

        let custom = create_note(
            &notes,
            CreateNoteInput {
                title: Some("Custom"),
                icon: Some("rocket-launch"),
                icon_color: Some("purple"),
                ..Default::default()
            },
        )
        .expect("custom icon note");
        assert_eq!(custom.icon.as_deref(), Some("rocket-launch"));
        assert_eq!(custom.icon_color.as_deref(), Some("purple"));

        let titles = list_note_titles(&notes).expect("titles");
        let title_entry = titles
            .iter()
            .find(|entry| entry.id == custom.id)
            .expect("title entry");
        assert_eq!(title_entry.icon.as_deref(), Some("rocket-launch"));
        assert_eq!(title_entry.icon_color.as_deref(), Some("purple"));
    }

    #[test]
    fn set_note_icon_updates_and_resets_without_bumping_version_or_updated_at() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        let updated = set_note_icon(&notes, note.id.as_str(), Some("compass"), Some("teal"))
            .expect("set icon");
        assert_eq!(updated.icon.as_deref(), Some("compass"));
        assert_eq!(updated.icon_color.as_deref(), Some("teal"));
        assert_eq!(updated.version, note.version);
        assert_eq!(updated.updated_at, note.updated_at);

        let listed = list_notes(&notes).expect("list");
        let summary = listed
            .iter()
            .find(|entry| entry.id == note.id)
            .expect("summary");
        assert_eq!(summary.icon.as_deref(), Some("compass"));
        assert_eq!(summary.icon_color.as_deref(), Some("teal"));

        let reset = set_note_icon(&notes, note.id.as_str(), None, None).expect("reset");
        assert_eq!(reset.icon, None);
        assert_eq!(reset.icon_color, None);
        assert_eq!(reset.version, note.version);

        // Editing still succeeds with the original version.
        update_note(
            &notes,
            UpdateNoteInput {
                note_id: note.id.as_str(),
                title: "Kept",
                content: "body".into(),
                expected_version: note.version,
            },
        )
        .expect("save after icon change");
    }

    #[test]
    fn set_note_icon_validates_inputs_and_requires_an_existing_note() {
        let (notes, _) = repositories();
        let note = create_empty(&notes);
        for bad_icon in ["", "Rocket", "-lead", "trail-", "two--dashes", "bad space"] {
            assert_eq!(
                set_note_icon(&notes, note.id.as_str(), Some(bad_icon), Some("blue"))
                    .expect_err(bad_icon)
                    .code,
                ErrorCode::ValidationFailed
            );
        }
        assert_eq!(
            set_note_icon(&notes, note.id.as_str(), Some("code"), Some("neon"))
                .expect_err("bad color")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            set_note_icon(&notes, "bad-id", Some("code"), Some("blue"))
                .expect_err("bad id")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            set_note_icon(
                &notes,
                NoteId::generate().as_str(),
                Some("code"),
                Some("blue")
            )
            .expect_err("missing")
            .code,
            ErrorCode::NotFound
        );
    }
}
