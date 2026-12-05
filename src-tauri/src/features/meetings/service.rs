//! Meeting use cases, shared by UI commands and (future) MCP tools.
//!
//! Rules: creating a meeting creates its note (kind `meeting`). The note is the
//! only title, and deleting the note deletes the meeting (database trigger).
//! Each lifecycle event is one conditional update; the capture flags follow the
//! stored state, changed only after the database accepted the event.

use super::adapters::audio_capture::{
    ActiveCapture, CaptureControl, CapturePaths, OpenedCaptures, RecordingClock,
};
use super::domain::{
    AudioSource, Meeting, MeetingEvent, MeetingId, MeetingKind, MeetingStatus, invalid_transition,
    next_status,
};
use super::ports::{MeetingDetail, MeetingRepository, NewMeeting, RecordingFiles, StatusChange};
use super::recording::{
    ActiveRecording, MeetingRecorder, TrackLevels, recording_file_name, safe_recording_path,
};
use crate::features::notes::domain::{NoteId, NoteTitle};
use crate::ipc::error::AppError;
use crate::persistence::now_millis;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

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
) -> Result<Meeting, AppError> {
    let current = repository.get(id)?.ok_or_else(meeting_not_found)?;
    if next_status(current.meeting.status, event).is_none() {
        return Err(invalid_transition(current.meeting.status, event));
    }
    match repository.transition(id, event, now_millis(), None)? {
        StatusChange::Changed(meeting) => Ok(meeting),
        StatusChange::NotFound => Err(meeting_not_found()),
        StatusChange::InvalidState(status) => Err(invalid_transition(status, event)),
    }
}

/// The two track files of a recording.
struct TrackFiles {
    microphone_name: String,
    microphone_path: PathBuf,
    system_name: String,
    system_path: PathBuf,
}

impl TrackFiles {
    fn for_meeting(recordings_dir: &Path, id: &MeetingId) -> Result<Self, AppError> {
        let microphone_name = recording_file_name(id, AudioSource::Microphone);
        let system_name = recording_file_name(id, AudioSource::System);
        Ok(Self {
            microphone_path: safe_recording_path(recordings_dir, &microphone_name)?,
            system_path: safe_recording_path(recordings_dir, &system_name)?,
            microphone_name,
            system_name,
        })
    }

    fn remove_all(&self) {
        let _ = std::fs::remove_file(&self.microphone_path);
        let _ = std::fs::remove_file(&self.system_path);
    }
}

fn discard_captures(recording: ActiveRecording, files: &TrackFiles) {
    // Finishing stops the devices; the partial files are removed so no orphan remains.
    recording.clock.pause();
    let _ = recording.microphone.finish();
    if let Some(system) = recording.system {
        let _ = system.finish();
    }
    files.remove_all();
}

/// Starts recording `meeting_id` as a meeting of `kind`: the microphone to
/// `<id>.wav` and, for a call (`Virtual`) whose system output can be captured,
/// system audio to `<id>-system.wav`. An in-person meeting never opens the
/// system capture. A missing system track never fails the start; the meeting
/// then stores no system file. `open_captures` opens the devices; the app
/// passes the real adapter, tests a fake.
pub fn start_recording<F>(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
    kind: MeetingKind,
    open_captures: F,
) -> Result<Meeting, AppError>
where
    F: FnOnce(&CapturePaths<'_>, &Arc<RecordingClock>) -> Result<OpenedCaptures, AppError>,
{
    let id = MeetingId::parse(meeting_id)?;
    recorder.reserve(&id)?;
    let result = begin_capture(repository, recorder, &id, kind, open_captures);
    if result.is_err() {
        recorder.release(&id);
    }
    result
}

fn begin_capture<F>(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    id: &MeetingId,
    kind: MeetingKind,
    open_captures: F,
) -> Result<Meeting, AppError>
where
    F: FnOnce(&CapturePaths<'_>, &Arc<RecordingClock>) -> Result<OpenedCaptures, AppError>,
{
    let current = repository.get(id)?.ok_or_else(meeting_not_found)?;
    if current.meeting.status != MeetingStatus::Draft {
        return Err(invalid_transition(
            current.meeting.status,
            MeetingEvent::Start,
        ));
    }

    let files = TrackFiles::for_meeting(recorder.recordings_dir(), id)?;
    std::fs::create_dir_all(recorder.recordings_dir())
        .map_err(|_| AppError::storage("The recordings folder could not be created."))?;
    let clock = Arc::new(RecordingClock::default());
    let paths = CapturePaths {
        microphone: &files.microphone_path,
        system: kind
            .records_system_audio()
            .then_some(files.system_path.as_path()),
    };
    let opened = match open_captures(&paths, &clock) {
        Ok(opened) => opened,
        Err(error) => {
            files.remove_all();
            return Err(error);
        }
    };
    // Both tracks are open: start them on the same instant.
    clock.resume();
    let recording = ActiveRecording {
        meeting_id: id.clone(),
        clock,
        microphone: opened.microphone,
        system: opened.system,
    };
    let stored_files = RecordingFiles {
        kind,
        microphone: files.microphone_name.clone(),
        system: recording.system.as_ref().map(|_| files.system_name.clone()),
    };

    match repository.transition(id, MeetingEvent::Start, now_millis(), Some(&stored_files)) {
        Ok(StatusChange::Changed(meeting)) => {
            recorder.activate(recording)?;
            Ok(meeting)
        }
        Ok(StatusChange::NotFound) => {
            discard_captures(recording, &files);
            Err(meeting_not_found())
        }
        Ok(StatusChange::InvalidState(status)) => {
            discard_captures(recording, &files);
            Err(invalid_transition(status, MeetingEvent::Start))
        }
        Err(error) => {
            discard_captures(recording, &files);
            Err(error)
        }
    }
}

/// Pauses the running recording. Both tracks stop being written until resume.
pub fn pause_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let controls = recorder.controls_for(&id)?;
    let meeting = apply_event(repository, &id, MeetingEvent::Pause)?;
    controls.clock.pause();
    Ok(meeting)
}

/// Resumes a paused recording; audio is appended to the same files.
pub fn resume_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let controls = recorder.controls_for(&id)?;
    let meeting = apply_event(repository, &id, MeetingEvent::Resume)?;
    controls.clock.resume();
    Ok(meeting)
}

/// Flips the mute of one source. Muted audio is written as silence, so the track
/// keeps its length. System audio that is not being recorded cannot be muted.
pub fn toggle_mute(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
    source: AudioSource,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let controls = recorder.controls_for(&id)?;
    let track = controls
        .track(source)
        .cloned()
        .ok_or_else(|| AppError::validation("System audio is not being recorded."))?;
    let meeting = apply_event(repository, &id, MeetingEvent::ToggleMute(source))?;
    track.set_muted(match source {
        AudioSource::Microphone => meeting.is_microphone_muted,
        AudioSource::System => meeting.is_system_muted,
    });
    Ok(meeting)
}

/// Voice-meter levels per track (0..=1): each track's loudest perceptual level
/// (`audio_capture::perceptual_level`) since the previous read. Paused audio and a muted track read as 0, matching what is written to
/// the files. A meeting that is not the one recording (or a busy recorder)
/// reads as silence with no system track: the meter is cosmetic, so it never
/// surfaces an error. Reads close together share one result (see
/// `SHARED_LEVEL_READ_WINDOW`).
pub fn recording_levels(
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<TrackLevels, AppError> {
    recording_levels_at(recorder, meeting_id, Instant::now())
}

fn recording_levels_at(
    recorder: &MeetingRecorder,
    meeting_id: &str,
    now: Instant,
) -> Result<TrackLevels, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let Ok(controls) = recorder.controls_for(&id) else {
        return Ok(TrackLevels {
            microphone: 0.0,
            system: None,
            is_system_audio_silent: false,
        });
    };
    if let Some(levels) = recorder.recent_levels(&id, now) {
        return Ok(levels);
    }
    let is_paused = controls.clock.is_paused();
    // Always clear every held level so audio from a paused or muted span never leaks into the next read.
    let audible = |track: &CaptureControl| {
        let level = track.take_level();
        if is_paused || track.is_muted() {
            0.0
        } else {
            level
        }
    };
    let levels = TrackLevels {
        microphone: audible(&controls.microphone),
        system: controls.system.as_deref().map(audible),
        // A muted track is silence the user asked for: no warning.
        is_system_audio_silent: controls
            .system
            .as_deref()
            .is_some_and(|track| !track.is_muted() && track.is_digitally_silent()),
    };
    recorder.remember_levels(&id, now, levels);
    Ok(levels)
}

/// Stops `meeting_id`: finishes its tracks, finalizes the files and ends the meeting.
/// This is the one stop path for the page and the floating popup. The devices are
/// released before the database is written, so a failed write never leaves a
/// device running. A stop on a meeting that already ended returns it unchanged,
/// and a meeting still marked recording without a capture (an earlier write failed)
/// is ended by this call.
pub fn stop_recording(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    stop_recording_then(repository, recorder, meeting_id, || {})
}

/// `stop_recording`, calling `on_released` as soon as the recorder no longer
/// holds the recording, before the slow part (finalizing the files, writing
/// the stop). The floating popup hides there instead of after the whole stop.
pub fn stop_recording_then(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
    on_released: impl FnOnce(),
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let active = recorder.take(&id)?;
    on_released();
    let finished = match active {
        Some(active) => finish_tracks(active),
        None => Ok(()),
    };
    let meeting = end_meeting(repository, &id)?;
    finished?;
    Ok(meeting)
}

/// Freezes the clock first, so both tracks are padded to the same length, then
/// finishes them. The microphone's error wins: it is the track that must exist.
fn finish_tracks(active: ActiveRecording) -> Result<(), AppError> {
    active.clock.pause();
    let microphone = active.microphone.finish();
    let system = active.system.map_or(Ok(()), ActiveCapture::finish);
    microphone.and(system)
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

    /// A machine where system audio can be captured: every requested track opens.
    fn fake_capture(
        paths: &CapturePaths<'_>,
        clock: &Arc<RecordingClock>,
    ) -> Result<OpenedCaptures, AppError> {
        Ok(OpenedCaptures {
            microphone: ActiveCapture::detached(clock.clone()),
            system: paths.system.map(|_| ActiveCapture::detached(clock.clone())),
        })
    }

    /// System audio unavailable (old macOS, permission refused): microphone only.
    fn microphone_only(
        _paths: &CapturePaths<'_>,
        clock: &Arc<RecordingClock>,
    ) -> Result<OpenedCaptures, AppError> {
        Ok(OpenedCaptures {
            microphone: ActiveCapture::detached(clock.clone()),
            system: None,
        })
    }

    fn files(name: &str) -> RecordingFiles {
        RecordingFiles {
            kind: MeetingKind::Virtual,
            microphone: name.to_owned(),
            system: None,
        }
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
            MeetingKind::Virtual,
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
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("first start");
        let again = start_recording(
            &meetings,
            &fixture.recorder,
            first.id.as_str(),
            MeetingKind::Virtual,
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
            MeetingKind::Virtual,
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

        let started = start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");
        assert_eq!(started.status, MeetingStatus::Recording);
        assert_eq!(started.recording_file, Some(format!("{id}.wav")));
        assert_eq!(
            started.system_recording_file,
            Some(format!("{id}-system.wav"))
        );
        assert!(!started.is_microphone_muted && !started.is_system_muted);
        assert_eq!(started.running_since, started.started_at);

        let paused = pause_recording(&meetings, recorder, &id).expect("pause");
        assert_eq!(paused.status, MeetingStatus::Paused);
        assert_eq!(paused.running_since, None);
        assert!(
            recorder
                .controls_for(&meeting.id)
                .expect("controls")
                .clock
                .is_paused()
        );

        let resumed = resume_recording(&meetings, recorder, &id).expect("resume");
        assert_eq!(resumed.status, MeetingStatus::Recording);
        assert!(
            !recorder
                .controls_for(&meeting.id)
                .expect("controls")
                .clock
                .is_paused()
        );

        let stopped = stop_recording(&meetings, recorder, &id).expect("stop");
        assert_eq!(stopped.status, MeetingStatus::Ended);
        assert!(stopped.ended_at.is_some());
        assert_eq!(stored(&meetings, &id).status, MeetingStatus::Ended);

        // An ended meeting cannot be recorded again.
        let again = start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture);
        assert_eq!(code(again.expect_err("ended")), ErrorCode::ValidationFailed);
    }

    #[test]
    fn stop_reports_the_release_before_the_meeting_is_ended() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Early release").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");

        let mut seen = None;
        let stopped = stop_recording_then(&meetings, recorder, &id, || {
            // The recording is no longer live, but its stop is not written yet.
            seen = Some((
                recorder.active_meeting_id().is_none(),
                stored(&meetings, &id).status,
            ));
        })
        .expect("stop");
        assert_eq!(seen, Some((true, MeetingStatus::Recording)));
        assert_eq!(stopped.status, MeetingStatus::Ended);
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
            code(
                toggle_mute(&meetings, recorder, &id, AudioSource::Microphone)
                    .expect_err("draft mute")
            ),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(stop_recording(&meetings, recorder, &id).expect_err("draft stop")),
            ErrorCode::ValidationFailed
        );

        start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");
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
            code(
                toggle_mute(&meetings, recorder, &id, AudioSource::Microphone)
                    .expect_err("ended mute")
            ),
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn stopping_an_ended_meeting_again_returns_it_unchanged() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Double stop").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");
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
            files: Option<&RecordingFiles>,
        ) -> Result<StatusChange, AppError> {
            if event == MeetingEvent::Stop && self.fail_next_stop.replace(false) {
                return Err(AppError::storage("The meeting could not be saved."));
            }
            self.inner.transition(id, event, now, files)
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
        start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            move |_: &CapturePaths<'_>, clock: &Arc<RecordingClock>| {
                Ok(OpenedCaptures {
                    microphone: ActiveCapture::detached_observed(clock.clone(), probe),
                    system: None,
                })
            },
        )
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
        start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            |paths, clock| {
                let refused = stop_recording(&meetings, &fixture.recorder, &id);
                assert_eq!(
                    code(refused.expect_err("still starting")),
                    ErrorCode::ValidationFailed
                );
                assert_eq!(stored(&meetings, &id).status, MeetingStatus::Draft);
                microphone_only(paths, clock)
            },
        )
        .expect("start");
    }

    #[test]
    fn recording_levels_report_each_track_and_silence_muted_or_paused_audio() {
        use crate::features::meetings::recording::SHARED_LEVEL_READ_WINDOW;

        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Meter").expect("create");
        let id = meeting.id.as_str().to_owned();
        let silent = TrackLevels {
            microphone: 0.0,
            system: None,
            is_system_audio_silent: false,
        };
        let start = Instant::now();
        // Each read in this test is a fresh one: past the shared-read window.
        let mut tick = 0_u32;
        let mut read = || {
            tick += 1;
            recording_levels_at(recorder, &id, start + SHARED_LEVEL_READ_WINDOW * 2 * tick)
                .expect("levels")
        };
        assert_eq!(read(), silent);

        start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");
        let controls = recorder.controls_for(&meeting.id).expect("controls");
        let system = controls.system.clone().expect("system track");
        let levels = |microphone: f32, system: f32| TrackLevels {
            microphone,
            system: Some(system),
            is_system_audio_silent: false,
        };
        controls.microphone.record_level(0.4);
        system.record_level(0.6);
        assert_eq!(read(), levels(0.4, 0.6));
        assert_eq!(read(), levels(0.0, 0.0), "each read drains the peaks");

        // Muting one track silences it alone.
        controls.microphone.record_level(0.4);
        system.record_level(0.6);
        toggle_mute(&meetings, recorder, &id, AudioSource::System).expect("mute system");
        assert_eq!(read(), levels(0.4, 0.0));

        // Digital silence is reported while the system track is unmuted only.
        system.set_digitally_silent(true);
        assert!(!read().is_system_audio_silent, "muted: no warning");
        toggle_mute(&meetings, recorder, &id, AudioSource::System).expect("unmute system");
        assert!(read().is_system_audio_silent);
        toggle_mute(&meetings, recorder, &id, AudioSource::System).expect("mute system");
        system.set_digitally_silent(false);

        pause_recording(&meetings, recorder, &id).expect("pause");
        controls.microphone.record_level(0.9);
        assert_eq!(read(), levels(0.0, 0.0));
        stop_recording(&meetings, recorder, &id).expect("stop");
        assert_eq!(read(), silent);
    }

    #[test]
    fn two_readers_within_the_window_share_one_read() {
        use crate::features::meetings::recording::SHARED_LEVEL_READ_WINDOW;

        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Two meters").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(
            &meetings,
            recorder,
            &id,
            MeetingKind::InPerson,
            fake_capture,
        )
        .expect("start");
        let controls = recorder.controls_for(&meeting.id).expect("controls");
        let start = Instant::now();
        controls.microphone.record_level(0.5);
        let page = recording_levels_at(recorder, &id, start).expect("page");
        let popup = recording_levels_at(recorder, &id, start + SHARED_LEVEL_READ_WINDOW / 2)
            .expect("popup");
        assert_eq!(page.microphone, 0.5);
        assert_eq!(popup, page, "the second meter sees the same peak");
        let later =
            recording_levels_at(recorder, &id, start + SHARED_LEVEL_READ_WINDOW).expect("later");
        assert_eq!(later.microphone, 0.0, "a read after the window is fresh");
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn an_in_person_meeting_never_opens_the_system_capture() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Room").expect("create");
        assert_eq!(
            meeting.kind,
            MeetingKind::Virtual,
            "the default before start"
        );
        let id = meeting.id.as_str().to_owned();
        let asked_for_system = Arc::new(AtomicBool::new(true));
        let probe = asked_for_system.clone();

        let started = start_recording(
            &meetings,
            recorder,
            &id,
            MeetingKind::InPerson,
            move |paths: &CapturePaths<'_>, clock: &Arc<RecordingClock>| {
                probe.store(paths.system.is_some(), Ordering::SeqCst);
                fake_capture(paths, clock)
            },
        )
        .expect("start");
        assert!(!asked_for_system.load(Ordering::SeqCst));
        assert_eq!(started.kind, MeetingKind::InPerson);
        assert_eq!(started.system_recording_file, None);
        assert_eq!(stored(&meetings, &id).kind, MeetingKind::InPerson);
        assert_eq!(
            recording_levels(recorder, &id).expect("levels").system,
            None
        );
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn a_virtual_meeting_asks_for_both_captures_and_stores_its_kind() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Call").expect("create");
        let id = meeting.id.as_str().to_owned();
        let asked_for_system = Arc::new(AtomicBool::new(false));
        let probe = asked_for_system.clone();
        let started = start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            move |paths: &CapturePaths<'_>, clock: &Arc<RecordingClock>| {
                probe.store(paths.system.is_some(), Ordering::SeqCst);
                fake_capture(paths, clock)
            },
        )
        .expect("start");
        assert!(asked_for_system.load(Ordering::SeqCst));
        assert_eq!(started.kind, MeetingKind::Virtual);
        assert!(started.system_recording_file.is_some());
        stop_recording(&meetings, &fixture.recorder, &id).expect("stop");
    }

    #[test]
    fn each_source_mutes_independently_without_changing_status() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Mute").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");
        let controls = recorder.controls_for(&meeting.id).expect("controls");
        let system = controls.system.clone().expect("system track");

        let muted = toggle_mute(&meetings, recorder, &id, AudioSource::Microphone).expect("mute");
        assert!(muted.is_microphone_muted && !muted.is_system_muted);
        assert_eq!(muted.status, MeetingStatus::Recording);
        assert!(controls.microphone.is_muted() && !system.is_muted());

        let both = toggle_mute(&meetings, recorder, &id, AudioSource::System).expect("mute system");
        assert!(both.is_microphone_muted && both.is_system_muted);
        assert!(controls.microphone.is_muted() && system.is_muted());

        pause_recording(&meetings, recorder, &id).expect("pause");
        let unmuted = toggle_mute(&meetings, recorder, &id, AudioSource::Microphone)
            .expect("unmute while paused");
        assert!(!unmuted.is_microphone_muted && unmuted.is_system_muted);
        assert_eq!(unmuted.status, MeetingStatus::Paused);
        assert!(!controls.microphone.is_muted() && system.is_muted());
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn both_tracks_share_one_clock_that_pause_and_stop_freeze() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Clock").expect("create");
        let id = meeting.id.as_str().to_owned();
        start_recording(&meetings, recorder, &id, MeetingKind::Virtual, fake_capture)
            .expect("start");
        let controls = recorder.controls_for(&meeting.id).expect("controls");
        let system = controls.system.clone().expect("system track");
        // Started together, after both tracks opened.
        assert!(!controls.microphone.is_paused() && !system.is_paused());
        pause_recording(&meetings, recorder, &id).expect("pause");
        assert!(controls.microphone.is_paused() && system.is_paused());
        resume_recording(&meetings, recorder, &id).expect("resume");
        assert!(!controls.microphone.is_paused() && !system.is_paused());
        stop_recording(&meetings, recorder, &id).expect("stop");
        assert!(
            controls.clock.is_paused(),
            "stop freezes the clock before padding"
        );
    }

    #[test]
    fn a_recording_without_system_audio_stores_no_system_file_and_refuses_its_mute() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let recorder = &fixture.recorder;
        let meeting = create_meeting(&meetings, "Mic only").expect("create");
        let id = meeting.id.as_str().to_owned();

        let started = start_recording(
            &meetings,
            recorder,
            &id,
            MeetingKind::Virtual,
            microphone_only,
        )
        .expect("start");
        assert_eq!(started.status, MeetingStatus::Recording);
        assert_eq!(started.recording_file, Some(format!("{id}.wav")));
        assert_eq!(started.system_recording_file, None);
        assert_eq!(
            code(
                toggle_mute(&meetings, recorder, &id, AudioSource::System)
                    .expect_err("no system track")
            ),
            ErrorCode::ValidationFailed
        );
        assert!(!stored(&meetings, &id).is_system_muted);
        // The microphone still works normally.
        toggle_mute(&meetings, recorder, &id, AudioSource::Microphone).expect("mute mic");
        stop_recording(&meetings, recorder, &id).expect("stop");
    }

    #[test]
    fn elapsed_time_excludes_paused_time() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_meeting(&meetings, "Clock").expect("create");
        let id = &meeting.id;
        let at = |event, now| match meetings
            .transition(id, event, now, Some(&files("f.wav")))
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

        let denied = start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            |_, _| Err(AppError::permission_denied("denied")),
        );
        assert_eq!(
            code(denied.expect_err("denied")),
            ErrorCode::PermissionDenied
        );
        let stored_meeting = stored(&meetings, &id);
        assert_eq!(stored_meeting.status, MeetingStatus::Draft);
        assert_eq!(stored_meeting.recording_file, None);

        start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("the slot was released");
    }

    #[test]
    fn starting_an_unknown_meeting_is_not_found_and_frees_the_recorder() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let unknown = MeetingId::generate();
        let error = start_recording(
            &meetings,
            &fixture.recorder,
            unknown.as_str(),
            MeetingKind::Virtual,
            fake_capture,
        )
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
        start_recording(
            &meetings,
            &fixture.recorder,
            &id,
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");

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
                Some(&files(&format!("{id}.wav"))),
            )
            .expect("start");

        assert_eq!(end_interrupted_recordings(&meetings).expect("recover"), 1);
        let stored_meeting = stored(&meetings, &id);
        assert_eq!(stored_meeting.status, MeetingStatus::Ended);
        assert!(stored_meeting.ended_at.is_some());
    }
}
