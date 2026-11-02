//! Meeting use cases, shared by UI commands and (future) MCP tools.
//!
//! Rules: creating a meeting creates its note (kind `meeting`). The note is the
//! only title, and deleting the note deletes the meeting (database trigger).
//! Each lifecycle event is one conditional update; the capture flags follow the
//! stored state, changed only after the database accepted the event.

use super::adapters::audio_capture::{ActiveCapture, CaptureControl};
use super::domain::{
    Meeting, MeetingEvent, MeetingId, MeetingStatus, invalid_transition, next_status,
};
use super::ports::{MeetingDetail, MeetingRepository, NewMeeting, StatusChange};
use super::recording::{
    ActiveRecording, MeetingRecorder, recording_file_name, safe_recording_path,
};
use crate::features::notes::domain::{NoteId, NoteTitle};
use crate::ipc::error::AppError;
use crate::persistence::now_millis;
use std::path::Path;
use std::sync::Arc;

fn meeting_not_found() -> AppError {
    AppError::not_found("The meeting does not exist.")
}

pub fn create_meeting(
    repository: &dyn MeetingRepository,
    title: &str,
) -> Result<Meeting, AppError> {
    let title = NoteTitle::parse(title)?;
    repository.create(NewMeeting {
        id: MeetingId::generate(),
        title,
        note_id: NoteId::generate(),
        now: now_millis(),
    })
}

pub fn get_meeting_for_note(
    repository: &dyn MeetingRepository,
    note_id: &str,
) -> Result<MeetingDetail, AppError> {
    let note_id = NoteId::parse(note_id)?;
    repository
        .get_for_note(&note_id)?
        .ok_or_else(meeting_not_found)
}

/// Reads one meeting (the popup polls it for the recording state).
pub fn get_meeting(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    repository
        .get(&id)?
        .map(|detail| detail.meeting)
        .ok_or_else(meeting_not_found)
}

/// Applies one event to the stored meeting and returns it.
fn apply_event(
    repository: &dyn MeetingRepository,
    id: &MeetingId,
    event: MeetingEvent,
    recording_file: Option<&str>,
) -> Result<Meeting, AppError> {
    let current = repository.get(id)?.ok_or_else(meeting_not_found)?;
    if next_status(current.meeting.status, event).is_none() {
        return Err(invalid_transition(current.meeting.status, event));
    }
    match repository.transition(id, event, now_millis(), recording_file)? {
        StatusChange::Changed(meeting) => Ok(meeting),
        StatusChange::NotFound => Err(meeting_not_found()),
        StatusChange::InvalidState(status) => Err(invalid_transition(status, event)),
    }
}

fn discard_capture(capture: ActiveCapture, path: &Path) {
    // Finishing stops the device; the partial file is removed so no orphan remains.
    let _ = capture.finish();
    let _ = std::fs::remove_file(path);
}

/// Starts recording `meeting_id` to its WAV file. `open_capture` opens the input
/// device; the app passes the real microphone adapter, tests pass a fake.
pub fn start_recording<F>(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
    open_capture: F,
) -> Result<Meeting, AppError>
where
    F: FnOnce(&Path) -> Result<ActiveCapture, AppError>,
{
    let id = MeetingId::parse(meeting_id)?;
    recorder.reserve(&id)?;
    let result = begin_capture(repository, recorder, &id, open_capture);
    if result.is_err() {
        recorder.release(&id);
    }
    result
}

fn begin_capture<F>(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    id: &MeetingId,
    open_capture: F,
) -> Result<Meeting, AppError>
where
    F: FnOnce(&Path) -> Result<ActiveCapture, AppError>,
{
    let current = repository.get(id)?.ok_or_else(meeting_not_found)?;
    if current.meeting.status != MeetingStatus::Draft {
        return Err(invalid_transition(
            current.meeting.status,
            MeetingEvent::Start,
        ));
    }

    let file_name = recording_file_name(id);
    let path = safe_recording_path(recorder.recordings_dir(), &file_name)?;
    std::fs::create_dir_all(recorder.recordings_dir())
        .map_err(|_| AppError::storage("The recordings folder could not be created."))?;
    let capture = match open_capture(&path) {
        Ok(capture) => capture,
        Err(error) => {
            let _ = std::fs::remove_file(&path);
            return Err(error);
        }
    };

    match repository.transition(id, MeetingEvent::Start, now_millis(), Some(&file_name)) {
        Ok(StatusChange::Changed(meeting)) => {
            recorder.activate(ActiveRecording {
                meeting_id: id.clone(),
                capture,
            })?;
            Ok(meeting)
        }
        Ok(StatusChange::NotFound) => {
            discard_capture(capture, &path);
            Err(meeting_not_found())
        }
        Ok(StatusChange::InvalidState(status)) => {
            discard_capture(capture, &path);
            Err(invalid_transition(status, MeetingEvent::Start))
        }
        Err(error) => {
            discard_capture(capture, &path);
            Err(error)
        }
    }
}

/// Pauses the running recording. Samples stop being written until resume.
pub fn pause_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let control = recorder.control_for(&id)?;
    let meeting = apply_event(repository, &id, MeetingEvent::Pause, None)?;
    control.set_paused(true);
    Ok(meeting)
}

/// Resumes a paused recording; audio is appended to the same file.
pub fn resume_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let control = recorder.control_for(&id)?;
    let meeting = apply_event(repository, &id, MeetingEvent::Resume, None)?;
    control.set_paused(false);
    Ok(meeting)
}

/// Flips the microphone mute. Muted audio is written as silence, so the timeline holds.
pub fn toggle_mute(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let control: Arc<CaptureControl> = recorder.control_for(&id)?;
    let meeting = apply_event(repository, &id, MeetingEvent::ToggleMute, None)?;
    control.set_muted(meeting.is_muted);
    Ok(meeting)
}

/// Loudest microphone peak (0..=1) since the previous read, for the voice meter.
/// Paused or muted audio reads as 0, matching what is written to the file. A
/// meeting that is not the one recording (or a busy recorder) also reads as 0:
/// the meter is cosmetic, so it never surfaces an error.
pub fn recording_level(recorder: &MeetingRecorder, meeting_id: &str) -> Result<f32, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let Ok(control) = recorder.control_for(&id) else {
        return Ok(0.0);
    };
    // Always clear the held peak so audio from a paused or muted span never leaks into the next read.
    let level = control.take_level();
    if control.is_paused() || control.is_muted() {
        return Ok(0.0);
    }
    Ok(level)
}

/// Stops `meeting_id`: finishes its capture, finalizes the file and ends the meeting.
/// This is the one stop path for the page and the floating popup. The device is
/// released before the database is written, so a failed write never leaves the
/// microphone running. A stop on a meeting that already ended returns it unchanged,
/// and a meeting still marked recording without a capture (an earlier write failed)
/// is ended by this call.
pub fn stop_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let finished = match recorder.take(&id)? {
        Some(active) => active.capture.finish(),
        None => Ok(()),
    };
    let meeting = end_meeting(repository, &id)?;
    finished?;
    Ok(meeting)
}

/// Writes the stop of a recording or paused meeting. An ended meeting is returned as stored.
fn end_meeting(repository: &dyn MeetingRepository, id: &MeetingId) -> Result<Meeting, AppError> {
    let current = load_meeting(repository, id)?;
    if current.status == MeetingStatus::Ended {
        return Ok(current);
    }
    if next_status(current.status, MeetingEvent::Stop).is_none() {
        return Err(invalid_transition(current.status, MeetingEvent::Stop));
    }
    match repository.transition(id, MeetingEvent::Stop, now_millis(), None)? {
        StatusChange::Changed(meeting) => Ok(meeting),
        StatusChange::NotFound => Err(meeting_not_found()),
        // The other window's stop won the race: the meeting is ended, as requested.
        StatusChange::InvalidState(MeetingStatus::Ended) => load_meeting(repository, id),
        StatusChange::InvalidState(status) => Err(invalid_transition(status, MeetingEvent::Stop)),
    }
}

fn load_meeting(repository: &dyn MeetingRepository, id: &MeetingId) -> Result<Meeting, AppError> {
    repository
        .get(id)?
        .map(|detail| detail.meeting)
        .ok_or_else(meeting_not_found)
}

/// Used on window close and app exit: finishes the running recording, if any.
pub fn finalize_active_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
) -> Result<(), AppError> {
    match recorder.active_meeting_id() {
        Some(id) => stop_recording(repository, recorder, id.as_str()).map(|_| ()),
        None => Ok(()),
    }
}

/// Ends meetings left recording or paused by a crash or forced quit. Called at
/// startup, when no recording can be running.
pub fn end_interrupted_recordings(repository: &dyn MeetingRepository) -> Result<usize, AppError> {
    repository.end_interrupted_recordings(now_millis())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::domain::NoteKind;
    use crate::features::notes::ports::NoteRepository;
    use crate::features::notes::service as note_service;
    use crate::features::notes::service::UpdateNoteInput;
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use rusqlite::params;
    use std::sync::atomic::{AtomicBool, Ordering};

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

    fn fake_capture(_path: &Path) -> Result<ActiveCapture, AppError> {
        Ok(ActiveCapture::detached())
    }

    fn temp_recordings_dir() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("notacion-recordings-test-{}", uuid::Uuid::new_v4()))
    }

    struct RecordingFixture {
        fixture: Fixture,
        recorder: MeetingRecorder,
        dir: std::path::PathBuf,
    }

    impl RecordingFixture {
        fn new() -> Self {
            let dir = temp_recordings_dir();
            Self {
                fixture: Fixture::new(),
                recorder: MeetingRecorder::new(dir.clone()),
                dir,
            }
        }

        fn meetings(&self) -> SqliteMeetingRepository {
            self.fixture.meetings()
        }
    }

    impl Drop for RecordingFixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn stored(meetings: &SqliteMeetingRepository, id: &str) -> Meeting {
        get_meeting_for_note_by_meeting(meetings, id).meeting
    }

    fn get_meeting_for_note_by_meeting(
        meetings: &SqliteMeetingRepository,
        id: &str,
    ) -> MeetingDetail {
        let meeting_id = MeetingId::parse(id).expect("id");
        meetings.get(&meeting_id).expect("get").expect("exists")
    }

    fn code(error: AppError) -> ErrorCode {
        error.code
    }

    #[test]
    fn create_meeting_creates_a_draft_meeting_with_a_meeting_note() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "  Weekly sync  ").expect("create");
        assert_eq!(meeting.title, "Weekly sync");
        assert_eq!(meeting.status, MeetingStatus::Draft);
        let note_id = meeting.note_id.clone().expect("note id");

        let note = fixture
            .notes()
            .get(&note_id)
            .expect("read note")
            .expect("note exists");
        assert_eq!(note.kind, NoteKind::Meeting);
        assert_eq!(note.title, "Weekly sync");
        assert!(note.content.is_empty());

        let detail = get_meeting_for_note(&meetings, note_id.as_str()).expect("by note");
        assert_eq!(detail.meeting.id, meeting.id);
    }

    #[test]
    fn renaming_the_note_renames_the_meeting() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Draft title").expect("create");
        let note_id = meeting.note_id.clone().expect("note id");
        let notes = fixture.notes();
        note_service::update_note(
            &notes,
            UpdateNoteInput {
                note_id: note_id.as_str(),
                title: "Planning",
                content: String::new(),
                expected_version: 1,
            },
        )
        .expect("rename note");

        let renamed = stored(&meetings, meeting.id.as_str());
        assert_eq!(renamed.title, "Planning");
    }

    #[test]
    fn deleting_the_note_deletes_the_meeting_and_its_segments() {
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
                    params![meeting.id.as_str()],
                )?;
                Ok(())
            })
            .expect("segment");

        note_service::delete_note(&fixture.notes(), note_id.as_str()).expect("delete note");

        assert!(meetings.get(&meeting.id).expect("get").is_none());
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
    fn a_meeting_being_recorded_keeps_its_note() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Live").expect("create");
        let note_id = meeting.note_id.clone().expect("note id");
        start_recording(
            &meetings,
            &fixture.recorder,
            meeting.id.as_str(),
            fake_capture,
        )
        .expect("start");

        let refused = note_service::delete_note(&fixture.fixture.notes(), note_id.as_str());
        assert_eq!(
            code(refused.expect_err("refused")),
            ErrorCode::ValidationFailed
        );
        assert!(meetings.get(&meeting.id).expect("get").is_some());
        stop_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("stop");
    }

    #[test]
    fn validation_limits_are_enforced() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        assert_eq!(
            code(create_meeting(&meetings, "   ").expect_err("empty")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(create_meeting(&meetings, &"a".repeat(201)).expect_err("long")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(
                get_meeting_for_note(&meetings, "not-a-uuid")
                    .err()
                    .expect("invalid id")
            ),
            ErrorCode::ValidationFailed
        );
        let unknown = NoteId::generate();
        assert_eq!(
            code(
                get_meeting_for_note(&meetings, unknown.as_str())
                    .err()
                    .expect("unknown")
            ),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn starting_twice_is_rejected_and_leaves_the_second_meeting_untouched() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let first = create_meeting(&meetings, "First").expect("create");
        let second = create_meeting(&meetings, "Second").expect("create");

        start_recording(
            &meetings,
            &fixture.recorder,
            first.id.as_str(),
            fake_capture,
        )
        .expect("first start");
        let again = start_recording(
            &meetings,
            &fixture.recorder,
            first.id.as_str(),
            fake_capture,
        );
        assert_eq!(
            code(again.expect_err("second start")),
            ErrorCode::ValidationFailed
        );
        let other = start_recording(
            &meetings,
            &fixture.recorder,
            second.id.as_str(),
            fake_capture,
        );
        assert_eq!(
            code(other.expect_err("other meeting")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            stored(&meetings, second.id.as_str()).status,
            MeetingStatus::Draft
        );
    }

    #[test]
    fn the_full_lifecycle_walks_draft_recording_paused_recording_ended() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Sprint review").expect("create");
        let id = meeting.id.as_str().to_owned();
        let recorder = &fixture.recorder;

        let started = start_recording(&meetings, recorder, &id, fake_capture).expect("start");
        assert_eq!(started.status, MeetingStatus::Recording);
        assert_eq!(started.recording_file, Some(format!("{id}.wav")));
        assert_eq!(started.running_since, started.started_at);

        let paused = pause_recording(&meetings, recorder, &id).expect("pause");
        assert_eq!(paused.status, MeetingStatus::Paused);
        assert_eq!(paused.running_since, None);
        assert!(
            recorder
                .control_for(&meeting.id)
                .expect("control")
                .is_paused()
        );

        let resumed = resume_recording(&meetings, recorder, &id).expect("resume");
        assert_eq!(resumed.status, MeetingStatus::Recording);
        assert!(
            !recorder
                .control_for(&meeting.id)
                .expect("control")
                .is_paused()
        );

        let stopped = stop_recording(&meetings, recorder, &id).expect("stop");
        assert_eq!(stopped.status, MeetingStatus::Ended);
        assert!(stopped.ended_at.is_some());
        assert_eq!(stored(&meetings, &id).status, MeetingStatus::Ended);

        // An ended meeting cannot be recorded again.
        let again = start_recording(&meetings, recorder, &id, fake_capture);
        assert_eq!(code(again.expect_err("ended")), ErrorCode::ValidationFailed);
    }

    #[test]
    fn invalid_transitions_are_refused_with_validation_failed() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Guards").expect("create");
        let id = meeting.id.as_str().to_owned();

        assert_eq!(
            code(pause_recording(&meetings, recorder, &id).expect_err("draft pause")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(resume_recording(&meetings, recorder, &id).expect_err("draft resume")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(toggle_mute(&meetings, recorder, &id).expect_err("draft mute")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(stop_recording(&meetings, recorder, &id).expect_err("draft stop")),
            ErrorCode::ValidationFailed
        );

        start_recording(&meetings, recorder, &id, fake_capture).expect("start");
        assert_eq!(
            code(resume_recording(&meetings, recorder, &id).expect_err("not paused")),
            ErrorCode::ValidationFailed
        );
        pause_recording(&meetings, recorder, &id).expect("pause");
        assert_eq!(
            code(pause_recording(&meetings, recorder, &id).expect_err("double pause")),
            ErrorCode::ValidationFailed
        );
        stop_recording(&meetings, recorder, &id).expect("stop");
        assert_eq!(
            code(toggle_mute(&meetings, recorder, &id).expect_err("ended mute")),
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn stopping_an_ended_meeting_again_returns_it_unchanged() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Double stop").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, &fixture.recorder, &id, fake_capture).expect("start");
        let first = stop_recording(&meetings, &fixture.recorder, &id).expect("first stop");

        // The other window (or a page that still shows Stop) asks again: same meeting, no error.
        let second = stop_recording(&meetings, &fixture.recorder, &id).expect("second stop");
        assert_eq!(second.status, MeetingStatus::Ended);
        assert_eq!(second.ended_at, first.ended_at);
        assert_eq!(second.active_ms, first.active_ms);
    }

    /// Delegates to the real repository but refuses the next `Stop` write once.
    struct FailNextStop<'a> {
        inner: &'a SqliteMeetingRepository,
        fail_next_stop: std::cell::Cell<bool>,
    }

    impl MeetingRepository for FailNextStop<'_> {
        fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError> {
            self.inner.get(id)
        }

        fn get_for_note(&self, note_id: &NoteId) -> Result<Option<MeetingDetail>, AppError> {
            self.inner.get_for_note(note_id)
        }

        fn create(&self, meeting: NewMeeting) -> Result<Meeting, AppError> {
            self.inner.create(meeting)
        }

        fn transition(
            &self,
            id: &MeetingId,
            event: MeetingEvent,
            now: i64,
            recording_file: Option<&str>,
        ) -> Result<StatusChange, AppError> {
            if event == MeetingEvent::Stop && self.fail_next_stop.replace(false) {
                return Err(AppError::storage("The meeting could not be saved."));
            }
            self.inner.transition(id, event, now, recording_file)
        }

        fn end_interrupted_recordings(&self, now: i64) -> Result<usize, AppError> {
            self.inner.end_interrupted_recordings(now)
        }
    }

    #[test]
    fn a_stop_whose_write_fails_still_finishes_the_capture_and_the_next_stop_ends_the_meeting() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Flaky write").expect("create");
        let id = meeting.id.as_str().to_owned();
        let finished = Arc::new(AtomicBool::new(false));
        let probe = finished.clone();
        start_recording(&meetings, &fixture.recorder, &id, move |_: &Path| {
            Ok(ActiveCapture::detached_observed(probe))
        })
        .expect("start");

        let failing = FailNextStop {
            inner: &meetings,
            fail_next_stop: std::cell::Cell::new(true),
        };
        let error = stop_recording(&failing, &fixture.recorder, &id).expect_err("write refused");
        assert_eq!(error.code, ErrorCode::StorageError);
        assert!(
            finished.load(Ordering::SeqCst),
            "the device is released even when the write fails"
        );
        assert!(fixture.recorder.active_meeting_id().is_none());
        assert_eq!(stored(&meetings, &id).status, MeetingStatus::Recording);

        // The stored meeting still says recording with no capture: the next stop ends it.
        let ended = stop_recording(&meetings, &fixture.recorder, &id).expect("retry stop");
        assert_eq!(ended.status, MeetingStatus::Ended);
    }

    #[test]
    fn a_stop_while_the_recording_is_starting_is_refused_and_leaves_the_draft_untouched() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Starting").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, &fixture.recorder, &id, |_: &Path| {
            let refused = stop_recording(&meetings, &fixture.recorder, &id);
            assert_eq!(
                code(refused.expect_err("still starting")),
                ErrorCode::ValidationFailed
            );
            assert_eq!(stored(&meetings, &id).status, MeetingStatus::Draft);
            Ok(ActiveCapture::detached())
        })
        .expect("start");
    }

    #[test]
    fn recording_level_reads_the_peak_and_is_silent_when_paused_or_muted() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Meter").expect("create");
        let id = meeting.id.as_str().to_owned();
        assert_eq!(recording_level(recorder, &id).expect("idle"), 0.0);

        start_recording(&meetings, recorder, &id, fake_capture).expect("start");
        let control = recorder.control_for(&meeting.id).expect("control");
        control.record_level(0.4);
        assert_eq!(recording_level(recorder, &id).expect("read"), 0.4);
        assert_eq!(recording_level(recorder, &id).expect("reset"), 0.0);

        control.record_level(0.7);
        toggle_mute(&meetings, recorder, &id).expect("mute");
        assert_eq!(recording_level(recorder, &id).expect("muted"), 0.0);
        toggle_mute(&meetings, recorder, &id).expect("unmute");

        pause_recording(&meetings, recorder, &id).expect("pause");
        control.record_level(0.9);
        assert_eq!(recording_level(recorder, &id).expect("paused"), 0.0);
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn mute_toggles_the_stored_state_and_the_capture_flag_without_changing_status() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Mute").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, recorder, &id, fake_capture).expect("start");
        let control = recorder.control_for(&meeting.id).expect("control");

        let muted = toggle_mute(&meetings, recorder, &id).expect("mute");
        assert!(muted.is_muted);
        assert_eq!(muted.status, MeetingStatus::Recording);
        assert!(control.is_muted());

        pause_recording(&meetings, recorder, &id).expect("pause");
        let unmuted = toggle_mute(&meetings, recorder, &id).expect("unmute while paused");
        assert!(!unmuted.is_muted);
        assert_eq!(unmuted.status, MeetingStatus::Paused);
        assert!(!control.is_muted());
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn elapsed_time_excludes_paused_time() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Clock").expect("create");
        let id = &meeting.id;
        let at = |event, now| match meetings
            .transition(id, event, now, Some("f.wav"))
            .expect("transition")
        {
            StatusChange::Changed(meeting) => meeting,
            _ => panic!("transition refused"),
        };
        at(MeetingEvent::Start, 1_000);
        at(MeetingEvent::Pause, 4_000);
        let paused = at(MeetingEvent::Resume, 10_000);
        // 3 s before the pause plus 2 s after the resume.
        assert_eq!(paused.active_ms, 3_000);
        let ended = at(MeetingEvent::Stop, 12_000);
        assert_eq!(ended.active_ms, 5_000);
        assert_eq!(ended.ended_at, Some(12_000));
        assert_eq!(ended.running_since, None);
    }

    #[test]
    fn a_failed_device_open_keeps_the_meeting_draft_and_frees_the_recorder() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "No mic").expect("create");
        let id = meeting.id.as_str().to_owned();

        let denied = start_recording(&meetings, &fixture.recorder, &id, |_| {
            Err(AppError::permission_denied("denied"))
        });
        assert_eq!(
            code(denied.expect_err("denied")),
            ErrorCode::PermissionDenied
        );
        let stored_meeting = stored(&meetings, &id);
        assert_eq!(stored_meeting.status, MeetingStatus::Draft);
        assert_eq!(stored_meeting.recording_file, None);

        start_recording(&meetings, &fixture.recorder, &id, fake_capture)
            .expect("the slot was released");
    }

    #[test]
    fn starting_an_unknown_meeting_is_not_found_and_frees_the_recorder() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let unknown = MeetingId::generate();
        let error = start_recording(&meetings, &fixture.recorder, unknown.as_str(), fake_capture)
            .expect_err("unknown");
        assert_eq!(error.code, ErrorCode::NotFound);
        assert!(fixture.recorder.active_meeting_id().is_none());
    }

    #[test]
    fn finalize_on_shutdown_ends_the_running_meeting() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Quit mid call").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, &fixture.recorder, &id, fake_capture).expect("start");

        finalize_active_recording(&meetings, &fixture.recorder).expect("finalize");
        assert_eq!(stored(&meetings, &id).status, MeetingStatus::Ended);
        // Nothing left to finalize: a second call is a no-op.
        finalize_active_recording(&meetings, &fixture.recorder).expect("noop");
    }

    #[test]
    fn interrupted_recordings_are_ended_at_startup() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Crashed").expect("create");
        let id = meeting.id.as_str().to_owned();
        // Simulates a crash: the row says recording, but no recorder owns it.
        meetings
            .transition(
                &meeting.id,
                MeetingEvent::Start,
                5,
                Some(&format!("{id}.wav")),
            )
            .expect("start");

        assert_eq!(end_interrupted_recordings(&meetings).expect("recover"), 1);
        let stored_meeting = stored(&meetings, &id);
        assert_eq!(stored_meeting.status, MeetingStatus::Ended);
        assert!(stored_meeting.ended_at.is_some());
    }
}
