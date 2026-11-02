//! Meeting use cases, shared by UI commands and (future) MCP tools.
//!
//! Rules: creating a meeting also creates its manual-notes note (a top-level note
//! titled like the meeting). Renaming renames that note. Deleting removes both.

use super::domain::{Meeting, MeetingId, MeetingTitle};
use super::ports::{MeetingDetail, MeetingRepository, NewMeeting, RenameMeetingOutcome};
use crate::features::notes::domain::NoteId;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

fn meeting_not_found() -> AppError {
    AppError::not_found("The meeting does not exist.")
}

fn version_conflict() -> AppError {
    AppError::conflict("The meeting was changed elsewhere. Reload it before saving again.")
}

fn validate_expected_version(expected_version: i64) -> Result<(), AppError> {
    if expected_version < 1 {
        return Err(AppError::validation("The expected version is not valid."));
    }
    Ok(())
}

pub fn create_meeting(
    repository: &dyn MeetingRepository,
    title: &str,
) -> Result<Meeting, AppError> {
    let title = MeetingTitle::parse(title)?;
    repository.create(NewMeeting {
        id: MeetingId::generate(),
        title,
        note_id: NoteId::generate(),
        now: now_millis(),
    })
}

pub fn list_meetings(repository: &dyn MeetingRepository) -> Result<Vec<Meeting>, AppError> {
    repository.list()
}

pub fn get_meeting(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
) -> Result<MeetingDetail, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    repository.get(&id)?.ok_or_else(meeting_not_found)
}

pub fn update_meeting_title(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
    expected_version: i64,
    title: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    validate_expected_version(expected_version)?;
    let title = MeetingTitle::parse(title)?;
    match repository.rename(&id, expected_version, &title, now_millis())? {
        RenameMeetingOutcome::Renamed(meeting) => Ok(meeting),
        RenameMeetingOutcome::NotFound => Err(meeting_not_found()),
        RenameMeetingOutcome::VersionMismatch => Err(version_conflict()),
    }
}

pub fn delete_meeting(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
) -> Result<(), AppError> {
    let id = MeetingId::parse(meeting_id)?;
    if repository.delete(&id)? {
        Ok(())
    } else {
        Err(meeting_not_found())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::ports::NoteRepository;
    use crate::persistence::Database;
    use std::sync::Arc;

    struct Fixture {
        database: Arc<Database>,
    }

    impl Fixture {
        fn new() -> Self {
            Self {
                database: Arc::new(Database::open_in_memory().expect("database")),
            }
        }

        fn meetings(&self) -> SqliteMeetingRepository {
            SqliteMeetingRepository::new(self.database.clone())
        }

        fn notes(&self) -> SqliteNoteRepository {
            SqliteNoteRepository::new(self.database.clone())
        }
    }

    #[test]
    fn create_meeting_creates_its_manual_notes_note() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "  Weekly sync  ").expect("create");
        assert_eq!(meeting.title, "Weekly sync");
        assert_eq!(meeting.version, 1);
        let note_id = meeting.note_id.clone().expect("note id");
        let note = fixture
            .notes()
            .get(&note_id)
            .expect("read note")
            .expect("note exists");
        assert_eq!(note.title, "Weekly sync");
        assert!(note.content.is_empty());
        assert!(note.group_id.is_none());
        assert!(note.parent_id.is_none());
    }

    #[test]
    fn list_orders_newest_first() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        for (title, now) in [("First", 10), ("Third", 30), ("Second", 20)] {
            meetings
                .create(NewMeeting {
                    id: MeetingId::generate(),
                    title: MeetingTitle::parse(title).expect("title"),
                    note_id: NoteId::generate(),
                    now,
                })
                .expect("create");
        }
        let titles: Vec<String> = list_meetings(&meetings)
            .expect("list")
            .into_iter()
            .map(|meeting| meeting.title)
            .collect();
        assert_eq!(titles, vec!["Third", "Second", "First"]);
    }

    #[test]
    fn rename_updates_title_and_note_and_rejects_stale_version() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Draft title").expect("create");
        let renamed =
            update_meeting_title(&meetings, meeting.id.as_str(), 1, "Planning").expect("rename");
        assert_eq!(renamed.title, "Planning");
        assert_eq!(renamed.version, 2);
        let note = fixture
            .notes()
            .get(meeting.note_id.as_ref().expect("note id"))
            .expect("read note")
            .expect("note exists");
        assert_eq!(note.title, "Planning");

        let stale = update_meeting_title(&meetings, meeting.id.as_str(), 1, "Stale");
        assert_eq!(
            stale.expect_err("conflict").code,
            crate::ipc::error::ErrorCode::Conflict
        );
    }

    #[test]
    fn delete_removes_meeting_segments_and_note() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Retro").expect("create");
        let note_id = meeting.note_id.clone().expect("note id");
        fixture
            .database
            .with_connection(|conn| {
                conn.execute(
                    "INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, speaker, text) \
                     VALUES (?1, 0, 0, 1000, NULL, 'hello')",
                    rusqlite::params![meeting.id.as_str()],
                )?;
                Ok(())
            })
            .expect("segment");

        delete_meeting(&meetings, meeting.id.as_str()).expect("delete");

        assert!(fixture.notes().get(&note_id).expect("read note").is_none());
        let gone = get_meeting(&meetings, meeting.id.as_str())
            .err()
            .map(|error| error.code);
        assert_eq!(gone, Some(crate::ipc::error::ErrorCode::NotFound));
        let segments: i64 = fixture
            .database
            .with_connection(|conn| {
                Ok(
                    conn.query_row("SELECT COUNT(*) FROM meeting_segments", [], |row| {
                        row.get(0)
                    })?,
                )
            })
            .expect("count");
        assert_eq!(segments, 0);
    }

    #[test]
    fn get_returns_meeting_with_empty_transcript() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Standup").expect("create");
        let detail = get_meeting(&meetings, meeting.id.as_str()).expect("get");
        assert_eq!(detail.meeting.title, "Standup");
        assert!(detail.segments.is_empty());
    }

    #[test]
    fn validation_limits_are_enforced() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let code = |result: Result<Meeting, AppError>| result.expect_err("error").code;
        let validation = crate::ipc::error::ErrorCode::ValidationFailed;
        assert_eq!(code(create_meeting(&meetings, "   ")), validation);
        assert_eq!(
            code(create_meeting(&meetings, &"a".repeat(201))),
            validation
        );
        assert_eq!(code(create_meeting(&meetings, "bad\ntitle")), validation);
        assert!(create_meeting(&meetings, &"a".repeat(200)).is_ok());

        let meeting = create_meeting(&meetings, "Limits").expect("create");
        let id = meeting.id.as_str();
        assert_eq!(
            code(update_meeting_title(&meetings, id, 0, "x")),
            validation
        );
        assert_eq!(
            update_meeting_title(&meetings, "not-a-uuid", 1, "x")
                .expect_err("invalid id")
                .code,
            validation
        );
        assert_eq!(
            delete_meeting(&meetings, "not-a-uuid")
                .expect_err("invalid id")
                .code,
            validation
        );
        let unknown = MeetingId::generate();
        assert_eq!(
            delete_meeting(&meetings, unknown.as_str())
                .expect_err("unknown")
                .code,
            crate::ipc::error::ErrorCode::NotFound
        );
    }
}
