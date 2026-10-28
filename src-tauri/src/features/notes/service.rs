//! Note use cases, shared by UI commands and (future) MCP tools.

use super::domain::{
    MAX_SEARCH_RESULTS, MarkdownContent, Note, NoteId, NoteSummary, NoteTitle, SearchQuery,
};
use super::ports::{
    CreateNoteOutcome, MoveNoteOutcome, NewNote, NoteRepository, UpdateNoteOutcome,
};
use crate::features::groups::domain::GroupId;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

pub struct CreateNoteInput<'a> {
    pub title: Option<&'a str>,
    pub content: Option<String>,
    pub group_id: Option<&'a str>,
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

fn parse_optional_group(raw: Option<&str>) -> Result<Option<GroupId>, AppError> {
    raw.map(GroupId::parse).transpose()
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

pub fn create_note(
    repository: &dyn NoteRepository,
    input: CreateNoteInput<'_>,
) -> Result<Note, AppError> {
    let new_note = NewNote {
        title: NoteTitle::parse_or_default(input.title)?,
        content: MarkdownContent::parse(input.content.unwrap_or_default())?,
        group_id: parse_optional_group(input.group_id)?,
        now: now_millis(),
    };
    match repository.create(new_note)? {
        CreateNoteOutcome::Created(note) => Ok(note),
        CreateNoteOutcome::GroupNotFound => Err(group_not_found()),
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
        UpdateNoteOutcome::Updated(note) => Ok(note),
        UpdateNoteOutcome::NotFound => Err(note_not_found()),
        UpdateNoteOutcome::VersionMismatch => Err(AppError::conflict(
            "The note was changed elsewhere. Reload it before saving again.",
        )),
    }
}

pub fn delete_note(repository: &dyn NoteRepository, note_id: &str) -> Result<(), AppError> {
    let id = NoteId::parse(note_id)?;
    if repository.delete(&id)? {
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
        MoveNoteOutcome::Moved(note) => Ok(note),
        MoveNoteOutcome::NoteNotFound => Err(note_not_found()),
        MoveNoteOutcome::GroupNotFound => Err(group_not_found()),
    }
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
}
