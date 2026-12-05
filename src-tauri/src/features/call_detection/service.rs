//! Call-detection use cases: the on/off preference and recording a detected
//! call. Recording reuses the meeting use cases (create a plain note holding
//! one meeting block, then start that meeting as a call), so every meeting
//! rule still applies.

use crate::features::meetings::adapters::audio_capture::{
    CapturePaths, OpenedCaptures, RecordingClock,
};
use crate::features::meetings::domain::{Meeting, MeetingKind};
use crate::features::meetings::ports::MeetingRepository;
use crate::features::meetings::recording::{MeetingRecorder, already_in_progress};
use crate::features::meetings::service as meeting_service;
use crate::features::theme::ports::{PreferenceKey, PreferenceStore};
use crate::ipc::error::AppError;
use std::sync::Arc;

const ENABLED_VALUE: &str = "on";
const DISABLED_VALUE: &str = "off";

/// Detection is on unless the user turned it off. Unknown stored values read as on.
pub fn is_call_detection_enabled(store: &dyn PreferenceStore) -> Result<bool, AppError> {
    Ok(store.load(PreferenceKey::CallDetection)?.as_deref() != Some(DISABLED_VALUE))
}

pub fn set_call_detection_enabled(
    store: &dyn PreferenceStore,
    is_enabled: bool,
) -> Result<bool, AppError> {
    let value = if is_enabled {
        ENABLED_VALUE
    } else {
        DISABLED_VALUE
    };
    store.save(PreferenceKey::CallDetection, value)?;
    Ok(is_enabled)
}

/// Outcome of "Record" on the prompt. The meeting (and its host note) exists
/// even when the recording could not start, so the user can retry from the note.
pub struct RecordedCall {
    pub meeting: Meeting,
    pub recording_error: Option<AppError>,
}

/// Creates a new note titled `title` whose content is one meeting block (the
/// meeting is titled `title` too) and starts recording that meeting as a call
/// (microphone plus system audio). Refused before creating anything when a
/// recording is already starting or running.
pub fn record_detected_call<F>(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    title: &str,
    open_captures: F,
) -> Result<RecordedCall, AppError>
where
    F: FnOnce(&CapturePaths<'_>, &Arc<RecordingClock>) -> Result<OpenedCaptures, AppError>,
{
    if recorder.is_busy() {
        return Err(already_in_progress());
    }
    let meeting =
        meeting_service::create_meeting_in_new_note(repository, title, MeetingKind::Virtual)?;
    match meeting_service::start_recording(
        repository,
        recorder,
        meeting.id.as_str(),
        MeetingKind::Virtual,
        open_captures,
    ) {
        Ok(started) => Ok(RecordedCall {
            meeting: started,
            recording_error: None,
        }),
        Err(error) => Ok(RecordedCall {
            meeting,
            recording_error: Some(error),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::meetings::adapters::audio_capture::ActiveCapture;
    use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
    use crate::features::meetings::domain::MeetingStatus;
    use crate::features::theme::adapters::sqlite::SqlitePreferenceStore;
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;

    struct Fixture {
        database: Arc<Database>,
        recorder: MeetingRecorder,
        dir: std::path::PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!(
                "notacion-call-detection-test-{}",
                uuid::Uuid::new_v4()
            ));
            Self {
                database: Arc::new(Database::open_in_memory().expect("database")),
                recorder: MeetingRecorder::new(dir.clone()),
                dir,
            }
        }

        fn meetings(&self) -> SqliteMeetingRepository {
            SqliteMeetingRepository::new(self.database.clone())
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn fake_capture(
        paths: &CapturePaths<'_>,
        clock: &Arc<RecordingClock>,
    ) -> Result<OpenedCaptures, AppError> {
        Ok(OpenedCaptures {
            microphone: ActiveCapture::detached(clock.clone()),
            system: paths.system.map(|_| ActiveCapture::detached(clock.clone())),
        })
    }

    fn failing_capture(
        _paths: &CapturePaths<'_>,
        _clock: &Arc<RecordingClock>,
    ) -> Result<OpenedCaptures, AppError> {
        Err(AppError::internal("No microphone."))
    }

    #[test]
    fn detection_defaults_to_on_and_round_trips() {
        let store =
            SqlitePreferenceStore::new(Arc::new(Database::open_in_memory().expect("database")));
        assert!(is_call_detection_enabled(&store).expect("read"));
        assert!(!set_call_detection_enabled(&store, false).expect("off"));
        assert!(!is_call_detection_enabled(&store).expect("read"));
        assert!(set_call_detection_enabled(&store, true).expect("on"));
        assert!(is_call_detection_enabled(&store).expect("read"));
        // A value written by something else never turns detection off.
        store
            .save(PreferenceKey::CallDetection, "maybe")
            .expect("save");
        assert!(is_call_detection_enabled(&store).expect("read"));
    }

    #[test]
    fn record_creates_a_note_with_one_meeting_block_and_records_it_as_a_call() {
        let fixture = Fixture::new();
        let repository = fixture.meetings();
        let recorded = record_detected_call(
            &repository,
            &fixture.recorder,
            "Zoom call · Nov 13, 2:07 PM",
            fake_capture,
        )
        .expect("record");
        assert!(recorded.recording_error.is_none());
        let meeting = recorded.meeting;
        assert_eq!(meeting.title, "Zoom call · Nov 13, 2:07 PM");
        assert_eq!(meeting.status, MeetingStatus::Recording);
        assert_eq!(meeting.kind, MeetingKind::Virtual);
        assert!(meeting.system_recording_file.is_some());
        let note_content: String = fixture
            .database
            .with_connection(|conn| {
                Ok(conn.query_row(
                    "SELECT content FROM notes WHERE id = ?1",
                    [meeting.note_id.as_str()],
                    |row| row.get(0),
                )?)
            })
            .expect("host note");
        assert_eq!(
            note_content,
            crate::features::meetings::markers::meeting_marker(meeting.id.as_str())
        );
        assert_eq!(
            fixture.recorder.active_meeting_id().as_ref(),
            Some(&meeting.id)
        );
        meeting_service::stop_recording(&repository, &fixture.recorder, meeting.id.as_str())
            .expect("stop");
    }

    #[test]
    fn a_failed_start_keeps_the_draft_meeting_and_reports_the_error() {
        let fixture = Fixture::new();
        let repository = fixture.meetings();
        let recorded = record_detected_call(
            &repository,
            &fixture.recorder,
            "Teams call",
            failing_capture,
        )
        .expect("meeting created");
        assert_eq!(recorded.meeting.status, MeetingStatus::Draft);
        assert!(recorded.recording_error.is_some());
        assert!(!fixture.recorder.is_busy());
    }

    #[test]
    fn refuses_while_another_recording_runs_without_creating_a_meeting() {
        let fixture = Fixture::new();
        let repository = fixture.meetings();
        let first = record_detected_call(&repository, &fixture.recorder, "Zoom call", fake_capture)
            .expect("first");
        let error =
            record_detected_call(&repository, &fixture.recorder, "Slack call", fake_capture)
                .err()
                .expect("refused");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
        let meetings: i64 = fixture
            .database
            .with_connection(|conn| {
                Ok(conn.query_row("SELECT COUNT(*) FROM meetings", [], |row| row.get(0))?)
            })
            .expect("count");
        assert_eq!(meetings, 1);
        meeting_service::stop_recording(&repository, &fixture.recorder, first.meeting.id.as_str())
            .expect("stop");
    }

    #[test]
    fn invalid_titles_are_rejected_before_anything_is_created() {
        let fixture = Fixture::new();
        let repository = fixture.meetings();
        let error = record_detected_call(&repository, &fixture.recorder, "  ", fake_capture)
            .err()
            .expect("invalid");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
        assert!(!fixture.recorder.is_busy());
    }
}
