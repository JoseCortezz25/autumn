//! Meeting use cases, shared by UI commands and (future) MCP tools.
//!
//! Rules (contract §14): a meeting is hosted by an existing note and shown in
//! it by a marker line the caller inserts. The meeting row is the source of
//! truth (title, own notes, transcript); removing its marker deletes nothing,
//! only `delete_meeting` does. Deleting the host note deletes its meetings
//! (database trigger). Each lifecycle event is one conditional update; the
//! capture flags follow the stored state, changed only after the database
//! accepted the event.

use super::adapters::audio_capture::{
    ActiveCapture, CaptureControl, CapturePaths, OpenedCaptures, RecordingClock,
};
use super::domain::{
    AudioSource, DEFAULT_MEETING_TITLE, Meeting, MeetingEvent, MeetingId, MeetingKind,
    MeetingNotes, MeetingStatus, invalid_transition, next_status,
};
use super::ports::{
    CreateMeetingOutcome, DeleteMeetingOutcome, MeetingDetail, MeetingRepository, NewMeeting,
    RecordingFiles, RecordingTrash, StatusChange, TrashError, UpdateMeetingNotesOutcome,
};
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

fn host_note_not_found() -> AppError {
    AppError::not_found("The note does not exist.")
}

/// The title of a new meeting: the given one, or the default when it is
/// missing or blank.
fn meeting_title(title: Option<&str>) -> Result<NoteTitle, AppError> {
    match title {
        Some(value) if !value.trim().is_empty() => NoteTitle::parse(value),
        _ => NoteTitle::parse(DEFAULT_MEETING_TITLE),
    }
}

/// Creates a draft meeting hosted by the existing note `note_id`. The note's
/// content is not touched: the caller inserts the marker (contract §14).
/// `kind` defaults to a call (`Virtual`); the start of the recording can
/// still choose another one.
pub fn create_meeting(
    repository: &dyn MeetingRepository,
    note_id: &str,
    title: Option<&str>,
    kind: Option<MeetingKind>,
) -> Result<Meeting, AppError> {
    let note_id = NoteId::parse(note_id)?;
    let title = meeting_title(title)?;
    match repository.create(NewMeeting {
        id: MeetingId::generate(),
        title,
        note_id,
        kind: kind.unwrap_or(MeetingKind::Virtual),
        now: now_millis(),
    })? {
        CreateMeetingOutcome::Created(meeting) => Ok(meeting),
        CreateMeetingOutcome::NoteNotFound => Err(host_note_not_found()),
    }
}

/// Creates a new top-level note titled `title` whose content is one meeting
/// block, and that draft meeting (call detection's "Record").
pub fn create_meeting_in_new_note(
    repository: &dyn MeetingRepository,
    title: &str,
    kind: MeetingKind,
) -> Result<Meeting, AppError> {
    let title = NoteTitle::parse(title)?;
    repository.create_with_host_note(NewMeeting {
        id: MeetingId::generate(),
        title,
        note_id: NoteId::generate(),
        kind,
        now: now_millis(),
    })
}

/// The meetings hosted by a note, oldest first (whether or not their markers
/// are still in its content).
pub fn list_meetings_for_note(
    repository: &dyn MeetingRepository,
    note_id: &str,
) -> Result<Vec<Meeting>, AppError> {
    let note_id = NoteId::parse(note_id)?;
    repository
        .list_for_note(&note_id)?
        .ok_or_else(host_note_not_found)
}

/// Reads one meeting (the popup polls it for the recording state).
pub fn get_meeting(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
) -> Result<Meeting, AppError> {
    get_meeting_detail(repository, meeting_id).map(|detail| detail.meeting)
}

/// Reads one meeting with its transcript segments (the meeting block).
pub fn get_meeting_detail(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
) -> Result<MeetingDetail, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    repository.get(&id)?.ok_or_else(meeting_not_found)
}

pub fn rename_meeting(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
    title: &str,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let title = NoteTitle::parse(title)?;
    repository
        .rename(&id, &title, now_millis())?
        .ok_or_else(meeting_not_found)
}

/// Replaces the meeting's own notes, guarded by `expected_notes_version`
/// (a stale value is `conflict`).
pub fn update_meeting_notes(
    repository: &dyn MeetingRepository,
    meeting_id: &str,
    notes: String,
    expected_notes_version: i64,
) -> Result<Meeting, AppError> {
    let id = MeetingId::parse(meeting_id)?;
    let notes = MeetingNotes::parse(notes)?;
    if expected_notes_version < 1 {
        return Err(AppError::validation("The notes version is not valid."));
    }
    match repository.update_notes(&id, &notes, expected_notes_version, now_millis())? {
        UpdateMeetingNotesOutcome::Updated(meeting) => Ok(meeting),
        UpdateMeetingNotesOutcome::NotFound => Err(meeting_not_found()),
        UpdateMeetingNotesOutcome::Conflict => Err(AppError::conflict(
            "The meeting notes changed since they were loaded.",
        )),
    }
}

fn live_meeting_error() -> AppError {
    AppError::validation("Stop the recording before deleting this meeting.")
}

/// Stops the transcription work of a meeting that was just deleted (the
/// transcription worker's cancel flag). Its job row went with the meeting in
/// the same transaction, so the worker can write nothing more for it; this
/// only makes a running job stop at its next checkpoint instead of finishing
/// a transcript nobody can see. Called after the commit, never before: a
/// refused delete must leave a running job alone.
pub type StopTranscription<'a> = &'a dyn Fn(&MeetingId);

/// Deletes a meeting with its transcript, its transcription job and its
/// recording files. Refused while it is recording, paused or starting. A
/// queued or running transcription is cancelled with it (contract §14.2).
pub fn delete_meeting(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    meeting_id: &str,
    stop_transcription: StopTranscription<'_>,
) -> Result<(), AppError> {
    let id = MeetingId::parse(meeting_id)?;
    if recorder.holds(&id) {
        return Err(live_meeting_error());
    }
    match repository.delete(&id)? {
        DeleteMeetingOutcome::Deleted { recording_files } => {
            stop_transcription(&id);
            remove_recording_files(recorder.recordings_dir(), &id, &recording_files);
            Ok(())
        }
        DeleteMeetingOutcome::NotFound => Err(meeting_not_found()),
        DeleteMeetingOutcome::Live => Err(live_meeting_error()),
    }
}

/// The log line for a failed `delete_meeting`: the meeting id (only when it is
/// a valid id, never other request text) and the error code, nothing else.
/// A failed delete of a meeting whose block was never inserted leaves an
/// empty draft hosted by its note (contract §14.2), so it must be traceable.
pub fn delete_failure_log(meeting_id: &str, error_code: &str) -> String {
    let id = MeetingId::parse(meeting_id)
        .map(|id| id.as_str().to_owned())
        .unwrap_or_else(|_| "(invalid id)".to_owned());
    format!("[autumn] could not delete meeting {id}: {error_code}")
}

/// Removes the WAV files a meeting can have: the two names derived from its
/// id and the stored names (a legacy recording may use another name). Best
/// effort: a missing file is fine, a file that cannot be removed is logged
/// (meeting id and error kind only, never a path) and left for the startup
/// sweep (which moves it to the Trash). Names that are not plain recording file names are never joined to
/// the folder.
fn remove_recording_files(recordings_dir: &Path, id: &MeetingId, stored: &[String]) {
    let derived = [
        recording_file_name(id, AudioSource::Microphone),
        recording_file_name(id, AudioSource::System),
    ];
    for name in derived.iter().chain(stored) {
        match safe_recording_path(recordings_dir, name) {
            Ok(path) => {
                remove_recording_file(&path, id);
            }
            Err(_) => eprintln!(
                "[autumn] skipped a stored recording name of meeting {} that is not a plain file name",
                id.as_str()
            ),
        }
    }
}

/// Removes one recording file; true when it was removed. A missing file is
/// not an error; any other failure is logged with the meeting id and the
/// error kind only.
fn remove_recording_file(path: &Path, id: &MeetingId) -> bool {
    match std::fs::remove_file(path) {
        Ok(()) => true,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(error) => {
            eprintln!(
                "[autumn] could not remove a recording file of meeting {}: {:?}",
                id.as_str(),
                error.kind()
            );
            false
        }
    }
}

/// The meeting a file in the recordings folder belongs to, when its name is
/// exactly one the app writes (`<meeting-id>.wav` or `<meeting-id>-system.wav`,
/// lowercase id). Any other name belongs to nobody.
fn recording_owner(file_name: &str) -> Option<MeetingId> {
    let stem = file_name.strip_suffix(".wav")?;
    let (raw_id, source) = match stem.strip_suffix("-system") {
        Some(raw_id) => (raw_id, AudioSource::System),
        None => (stem, AudioSource::Microphone),
    };
    let id = MeetingId::parse(raw_id).ok()?;
    (recording_file_name(&id, source) == file_name).then_some(id)
}

/// Startup sweep: moves to the operating system's Trash the recording files
/// whose meeting no longer exists (a note deleted through MCP, a file that
/// could not be removed on delete), so the user can get them back. It never
/// deletes a file: one the Trash refuses stays where it is (logged with the
/// meeting id and an error code only) and the sweep goes on with the next.
/// Only regular files directly in the recordings folder whose name is one the
/// app writes are considered, in name order; other names, folders and
/// symlinks are never touched, and nothing is touched while a recording is
/// starting or live. Returns how many files were moved.
pub fn sweep_orphan_recordings(
    repository: &dyn MeetingRepository,
    recorder: &MeetingRecorder,
    trash: &dyn RecordingTrash,
) -> Result<usize, AppError> {
    if recorder.is_busy() {
        return Ok(0);
    }
    let entries = match std::fs::read_dir(recorder.recordings_dir()) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(_) => {
            return Err(AppError::storage(
                "The recordings folder could not be read.",
            ));
        }
    };
    let mut files: Vec<(MeetingId, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        // `DirEntry::file_type` does not follow symlinks.
        let is_file = entry.file_type().is_ok_and(|kind| kind.is_file());
        let owner = entry.file_name().to_str().and_then(recording_owner);
        if let (true, Some(id)) = (is_file, owner) {
            files.push((id, entry.path()));
        }
    }
    files.sort_by(|left, right| left.1.cmp(&right.1));
    let mut ids: Vec<MeetingId> = files.iter().map(|(id, _)| id.clone()).collect();
    ids.sort_by(|left, right| left.as_str().cmp(right.as_str()));
    ids.dedup();
    let existing = repository.existing_ids(&ids)?;
    let mut moved = 0;
    for (id, path) in &files {
        if existing.contains(id) || recorder.holds(id) {
            continue;
        }
        match trash.move_to_trash(path) {
            Ok(()) => moved += 1,
            Err(error) => eprintln!("{}", trash_failure_log(id, &error)),
        }
    }
    Ok(moved)
}

/// The log line for a recording file the Trash refused: the meeting id and
/// the error code, never a path.
fn trash_failure_log(id: &MeetingId, error: &TrashError) -> String {
    format!(
        "[autumn] could not move a recording file of meeting {} to the Trash: {}",
        id.as_str(),
        error.code()
    )
}

/// The meetings a delete of `note_id` (and its descendants) would remove.
/// Read before the delete, so their recording files can be removed after it.
pub fn meetings_in_note_tree(
    repository: &dyn MeetingRepository,
    note_id: &str,
) -> Result<Vec<MeetingId>, AppError> {
    let note_id = NoteId::parse(note_id)?;
    repository.ids_in_note_tree(&note_id)
}

/// After a note delete: stops the transcription of the meetings among
/// `candidates` that no longer exist and removes their recording files. A
/// meeting that still exists (the delete failed or did not reach it) keeps
/// its job and its files.
pub fn remove_recordings_of_deleted_meetings(
    repository: &dyn MeetingRepository,
    recordings_dir: &Path,
    candidates: &[MeetingId],
    stop_transcription: StopTranscription<'_>,
) -> Result<(), AppError> {
    if candidates.is_empty() {
        return Ok(());
    }
    let remaining = repository.existing_ids(candidates)?;
    for id in candidates.iter().filter(|id| !remaining.contains(id)) {
        stop_transcription(id);
        remove_recording_files(recordings_dir, id, &[]);
    }
    Ok(())
}

/// Runs `delete` (a delete of the notes `note_ids` and everything below
/// them), then stops the transcription and removes the recording files of
/// the meetings it deleted. That cleanup is best effort: reading the meetings
/// or removing a file never fails the delete, failures are logged (error
/// codes and ids only) and the startup sweep moves files left behind to the
/// Trash. Used by the app's note and row deletes; the MCP server deletes notes
/// without this step, so their files wait for the next sweep.
pub fn delete_notes_with_their_recordings<T>(
    repository: &dyn MeetingRepository,
    recordings_dir: &Path,
    note_ids: &[String],
    stop_transcription: StopTranscription<'_>,
    delete: impl FnOnce() -> Result<T, AppError>,
) -> Result<T, AppError> {
    let mut candidates: Vec<MeetingId> = Vec::new();
    for note_id in note_ids {
        match meetings_in_note_tree(repository, note_id) {
            Ok(ids) => candidates.extend(ids),
            Err(error) => eprintln!(
                "[autumn] could not list the meetings of a note before its delete: {error}"
            ),
        }
    }
    let deleted = delete()?;
    if let Err(error) = remove_recordings_of_deleted_meetings(
        repository,
        recordings_dir,
        &candidates,
        stop_transcription,
    ) {
        eprintln!("[autumn] could not remove deleted meetings' recordings: {error}");
    }
    Ok(deleted)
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
    use crate::features::notes::ports::NoteRepository;
    use crate::features::notes::service as note_service;
    use crate::features::notes::service::CreateNoteInput;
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
        std::env::temp_dir().join(format!("autumn-recordings-test-{}", uuid::Uuid::new_v4()))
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

    /// A Trash in a temp folder: a moved file keeps its name there. Files
    /// listed in `refused` fail with `refused` and stay where they are.
    struct FakeTrash {
        dir: std::path::PathBuf,
        refused: Vec<std::path::PathBuf>,
    }

    impl FakeTrash {
        fn new() -> Self {
            Self::refusing(Vec::new())
        }

        fn refusing(refused: Vec<std::path::PathBuf>) -> Self {
            let dir = temp_recordings_dir();
            std::fs::create_dir_all(&dir).expect("trash dir");
            Self { dir, refused }
        }

        fn holds(&self, original: &Path) -> bool {
            original
                .file_name()
                .is_some_and(|name| self.dir.join(name).is_file())
        }
    }

    impl RecordingTrash for FakeTrash {
        fn move_to_trash(&self, path: &Path) -> Result<(), TrashError> {
            if self.refused.iter().any(|refused| refused == path) {
                return Err(TrashError::new("refused"));
            }
            let name = path.file_name().ok_or_else(|| TrashError::new("no_name"))?;
            std::fs::rename(path, self.dir.join(name)).map_err(|_| TrashError::new("io"))
        }
    }

    impl Drop for FakeTrash {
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

    /// A draft meeting in a new host note (the call-detection path).
    fn create_titled(meetings: &SqliteMeetingRepository, title: &str) -> Result<Meeting, AppError> {
        create_meeting_in_new_note(meetings, title, MeetingKind::Virtual)
    }

    fn host_note(fixture: &Fixture, title: &str) -> String {
        note_service::create_note(
            &fixture.notes(),
            CreateNoteInput {
                title: Some(title),
                content: Some("Agenda".to_owned()),
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("host note")
        .id
        .as_str()
        .to_owned()
    }

    fn count(fixture: &Fixture, table: &str) -> i64 {
        fixture
            .database
            .with_connection(|conn| {
                Ok(
                    conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                        row.get(0)
                    })?,
                )
            })
            .expect("count")
    }

    #[test]
    fn create_meeting_hosts_a_draft_meeting_in_an_existing_note_without_touching_it() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let note_id = host_note(&fixture, "Weekly");
        let meeting =
            create_meeting(&meetings, &note_id, Some("  Weekly sync  "), None).expect("create");
        assert_eq!(meeting.title, "Weekly sync");
        assert_eq!(meeting.status, MeetingStatus::Draft);
        assert_eq!(meeting.kind, MeetingKind::Virtual);
        assert_eq!(meeting.note_id.as_str(), note_id);
        assert_eq!((meeting.notes.as_str(), meeting.notes_version), ("", 1));

        let note = fixture
            .notes()
            .get(&NoteId::parse(&note_id).expect("id"))
            .expect("read note")
            .expect("note exists");
        assert_eq!((note.content.as_str(), note.version), ("Agenda", 1));

        let in_person = create_meeting(&meetings, &note_id, None, Some(MeetingKind::InPerson))
            .expect("second meeting");
        assert_eq!(in_person.title, DEFAULT_MEETING_TITLE);
        assert_eq!(in_person.kind, MeetingKind::InPerson);
        let listed: Vec<MeetingId> = list_meetings_for_note(&meetings, &note_id)
            .expect("list")
            .into_iter()
            .map(|meeting| meeting.id)
            .collect();
        assert_eq!(listed, vec![meeting.id, in_person.id]);
    }

    #[test]
    fn meetings_created_in_the_same_millisecond_are_listed_in_creation_order() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let note_id = NoteId::parse(&host_note(&fixture, "Weekly")).expect("id");
        // The second id sorts first: only the creation order can put it last.
        let ids = [
            "ffffffff-ffff-4fff-bfff-ffffffffffff",
            "00000000-0000-4000-8000-000000000000",
        ]
        .map(|raw| MeetingId::parse(raw).expect("id"));
        for id in &ids {
            meetings
                .create(NewMeeting {
                    id: id.clone(),
                    title: NoteTitle::parse("Meeting").expect("title"),
                    note_id: note_id.clone(),
                    kind: MeetingKind::Virtual,
                    now: 1_000,
                })
                .expect("create");
        }
        let listed: Vec<MeetingId> = list_meetings_for_note(&meetings, note_id.as_str())
            .expect("list")
            .into_iter()
            .map(|meeting| meeting.id)
            .collect();
        assert_eq!(listed, ids.to_vec());
    }

    #[test]
    fn create_meeting_needs_an_existing_host_note() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let unknown = NoteId::generate();
        assert_eq!(
            code(create_meeting(&meetings, unknown.as_str(), None, None).expect_err("missing")),
            ErrorCode::NotFound
        );
        assert_eq!(
            code(create_meeting(&meetings, "not-a-uuid", None, None).expect_err("invalid")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(count(&fixture, "meetings"), 0);
    }

    #[test]
    fn a_meeting_in_a_new_note_gets_a_plain_note_holding_its_block() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let meeting = create_titled(&meetings, "Zoom call").expect("create");
        let note = fixture
            .notes()
            .get(&meeting.note_id)
            .expect("read note")
            .expect("note exists");
        assert_eq!(note.title, "Zoom call");
        assert_eq!(
            note.content,
            crate::features::meetings::markers::meeting_marker(meeting.id.as_str())
        );
        assert_eq!(note.parent_id, None);
    }

    #[test]
    fn renaming_the_meeting_never_touches_the_host_note() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let note_id = host_note(&fixture, "Host");
        let meeting = create_meeting(&meetings, &note_id, None, None).expect("create");
        let renamed =
            rename_meeting(&meetings, meeting.id.as_str(), "  Planning ").expect("rename");
        assert_eq!(renamed.title, "Planning");
        assert_eq!(renamed.version, meeting.version + 1);
        let note = fixture
            .notes()
            .get(&meeting.note_id)
            .expect("read")
            .expect("exists");
        assert_eq!((note.title.as_str(), note.version), ("Host", 1));
        assert_eq!(
            code(rename_meeting(&meetings, meeting.id.as_str(), " ").expect_err("blank")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(rename_meeting(&meetings, MeetingId::generate().as_str(), "X").expect_err("gone")),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn meeting_notes_are_saved_under_their_own_version() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_titled(&meetings, "Notes").expect("create");
        start_recording(
            &meetings,
            &fixture.recorder,
            meeting.id.as_str(),
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");
        // A recording control bumps `version`, never `notes_version`.
        pause_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("pause");

        let saved = update_meeting_notes(&meetings, meeting.id.as_str(), "- decision".into(), 1)
            .expect("save while paused");
        assert_eq!(
            (saved.notes.as_str(), saved.notes_version),
            ("- decision", 2)
        );
        assert_eq!(
            code(
                update_meeting_notes(&meetings, meeting.id.as_str(), "stale".into(), 1)
                    .expect_err("stale")
            ),
            ErrorCode::Conflict
        );
        assert_eq!(
            code(
                update_meeting_notes(
                    &meetings,
                    meeting.id.as_str(),
                    "a".repeat(crate::features::meetings::domain::MAX_MEETING_NOTES_BYTES + 1),
                    2
                )
                .expect_err("too long")
            ),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(
                update_meeting_notes(&meetings, MeetingId::generate().as_str(), String::new(), 1)
                    .expect_err("gone")
            ),
            ErrorCode::NotFound
        );
        assert_eq!(stored(&meetings, meeting.id.as_str()).notes, "- decision");
        stop_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("stop");
    }

    fn add_segment(fixture: &Fixture, meeting_id: &MeetingId) {
        fixture
            .database
            .with_connection(|conn| {
                conn.execute(
                    "INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, speaker, text) \
                     VALUES (?1, 0, 0, 1000, NULL, 'hello')",
                    params![meeting_id.as_str()],
                )?;
                conn.execute(
                    "INSERT INTO transcription_jobs (meeting_id, state, requested_at, updated_at) \
                     VALUES (?1, 'done', 1, 1)",
                    params![meeting_id.as_str()],
                )?;
                Ok(())
            })
            .expect("segment and job");
    }

    #[test]
    fn deleting_the_host_note_deletes_its_meetings_segments_and_jobs() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        let note_id = host_note(&fixture, "Retro");
        let first = create_meeting(&meetings, &note_id, None, None).expect("first");
        let second = create_meeting(&meetings, &note_id, None, None).expect("second");
        add_segment(&fixture, &first.id);
        let other = create_titled(&meetings, "Elsewhere").expect("other");

        note_service::delete_note(&fixture.notes(), &note_id).expect("delete note");

        assert!(meetings.get(&first.id).expect("get").is_none());
        assert!(meetings.get(&second.id).expect("get").is_none());
        assert!(meetings.get(&other.id).expect("get").is_some());
        assert_eq!(count(&fixture, "meeting_segments"), 0);
        assert_eq!(count(&fixture, "transcription_jobs"), 0);
    }

    #[test]
    fn a_live_meeting_keeps_its_host_note_and_the_notes_above_it() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let parent = host_note(&fixture.fixture, "Parent");
        let child = note_service::create_note(
            &fixture.fixture.notes(),
            CreateNoteInput {
                title: Some("Child"),
                content: None,
                group_id: None,
                parent_id: Some(&parent),
                ..Default::default()
            },
        )
        .expect("child")
        .id;
        let meeting = create_meeting(&meetings, child.as_str(), None, None).expect("create");
        start_recording(
            &meetings,
            &fixture.recorder,
            meeting.id.as_str(),
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");

        for note_id in [child.as_str(), parent.as_str()] {
            let refused = note_service::delete_note(&fixture.fixture.notes(), note_id);
            assert_eq!(
                code(refused.expect_err("refused")),
                ErrorCode::ValidationFailed
            );
        }
        pause_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("pause");
        assert!(note_service::delete_note(&fixture.fixture.notes(), &parent).is_err());
        assert!(meetings.get(&meeting.id).expect("get").is_some());

        stop_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("stop");
        note_service::delete_note(&fixture.fixture.notes(), &parent).expect("delete after stop");
        assert!(meetings.get(&meeting.id).expect("get").is_none());
    }

    #[test]
    fn delete_meeting_removes_its_transcript_job_and_files_but_never_a_live_one() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_titled(&meetings, "Delete me").expect("create");
        start_recording(
            &meetings,
            &fixture.recorder,
            meeting.id.as_str(),
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");
        assert_eq!(
            code(
                delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {})
                    .expect_err("recording")
            ),
            ErrorCode::ValidationFailed
        );
        pause_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("pause");
        assert!(
            delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {}).is_err()
        );
        stop_recording(&meetings, &fixture.recorder, meeting.id.as_str()).expect("stop");

        add_segment(&fixture.fixture, &meeting.id);
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        let microphone = fixture.dir.join(format!("{}.wav", meeting.id.as_str()));
        let system = fixture
            .dir
            .join(format!("{}-system.wav", meeting.id.as_str()));
        let unrelated = fixture.dir.join("keep.wav");
        for path in [&microphone, &system, &unrelated] {
            std::fs::write(path, b"RIFF").expect("file");
        }

        delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {}).expect("delete");

        assert!(meetings.get(&meeting.id).expect("get").is_none());
        assert_eq!(count(&fixture.fixture, "meeting_segments"), 0);
        assert_eq!(count(&fixture.fixture, "transcription_jobs"), 0);
        assert!(!microphone.exists() && !system.exists());
        assert!(unrelated.exists());
        // The host note stays: removing a meeting never edits or deletes notes.
        assert!(
            fixture
                .fixture
                .notes()
                .get(&meeting.note_id)
                .expect("read")
                .is_some()
        );
        assert_eq!(
            code(
                delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {})
                    .expect_err("gone")
            ),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn recordings_of_meetings_deleted_with_their_note_are_removed() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let note_id = host_note(&fixture.fixture, "Host");
        let gone = create_meeting(&meetings, &note_id, None, None).expect("gone");
        let kept = create_titled(&meetings, "Kept").expect("kept");
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        let gone_file = fixture.dir.join(format!("{}.wav", gone.id.as_str()));
        let kept_file = fixture.dir.join(format!("{}.wav", kept.id.as_str()));
        std::fs::write(&gone_file, b"RIFF").expect("file");
        std::fs::write(&kept_file, b"RIFF").expect("file");

        let candidates = meetings_in_note_tree(&meetings, &note_id).expect("ids");
        assert_eq!(candidates, vec![gone.id.clone()]);
        note_service::delete_note(&fixture.fixture.notes(), &note_id).expect("delete");
        let stopped = std::cell::RefCell::new(Vec::new());
        remove_recordings_of_deleted_meetings(
            &meetings,
            &fixture.dir,
            &[gone.id.clone(), kept.id.clone()],
            &|id| stopped.borrow_mut().push(id.clone()),
        )
        .expect("cleanup");

        assert_eq!(
            stopped.into_inner(),
            vec![gone.id.clone()],
            "only the deleted meeting's transcription is stopped"
        );
        assert!(!gone_file.exists());
        assert!(
            kept_file.exists(),
            "a meeting that still exists keeps its files"
        );
    }

    #[test]
    fn delete_meeting_is_refused_while_its_recording_is_starting() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let meeting = create_titled(&meetings, "Starting").expect("create");
        // `start_recording` reserves the recorder before the database knows.
        fixture.recorder.reserve(&meeting.id).expect("reserve");
        let stopped = std::cell::Cell::new(false);
        assert_eq!(
            code(
                delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {
                    stopped.set(true);
                })
                .expect_err("starting")
            ),
            ErrorCode::ValidationFailed
        );
        assert!(meetings.get(&meeting.id).expect("get").is_some());
        assert!(!stopped.get(), "a refused delete stops nothing");

        fixture.recorder.release(&meeting.id);
        delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|_| {})
            .expect("delete once the start gave up");
    }

    #[test]
    fn delete_meeting_cancels_its_queued_or_running_transcription() {
        for state in ["queued", "transcribing"] {
            let fixture = RecordingFixture::new();
            let meetings = fixture.meetings();
            let meeting = create_titled(&meetings, "Transcribed").expect("create");
            fixture
                .fixture
                .database
                .with_connection(|conn| {
                    conn.execute(
                        "INSERT INTO transcription_jobs (meeting_id, state, requested_at, updated_at) \
                         VALUES (?1, ?2, 1, 1)",
                        params![meeting.id.as_str(), state],
                    )?;
                    Ok(())
                })
                .expect("job");
            let stopped = std::cell::RefCell::new(Vec::new());
            delete_meeting(&meetings, &fixture.recorder, meeting.id.as_str(), &|id| {
                stopped.borrow_mut().push(id.clone());
            })
            .expect("delete");
            assert_eq!(count(&fixture.fixture, "transcription_jobs"), 0, "{state}");
            assert_eq!(stopped.into_inner(), vec![meeting.id.clone()], "{state}");
        }
    }

    #[test]
    fn a_failed_delete_logs_the_id_and_the_code_only() {
        let id = MeetingId::generate();
        let code = AppError::storage("The local database operation failed.")
            .code
            .as_str();
        assert_eq!(
            delete_failure_log(id.as_str(), code),
            format!(
                "[autumn] could not delete meeting {}: storage_error",
                id.as_str()
            )
        );
        assert_eq!(
            delete_failure_log("../secret notes", code),
            "[autumn] could not delete meeting (invalid id): storage_error"
        );
    }

    #[test]
    fn delete_meeting_that_does_not_exist_stops_nothing() {
        let fixture = RecordingFixture::new();
        let stopped = std::cell::Cell::new(false);
        let unknown = MeetingId::generate();
        assert_eq!(
            code(
                delete_meeting(
                    &fixture.meetings(),
                    &fixture.recorder,
                    unknown.as_str(),
                    &|_| {
                        stopped.set(true);
                    }
                )
                .expect_err("unknown")
            ),
            ErrorCode::NotFound
        );
        assert!(!stopped.get());
    }

    #[test]
    fn deleting_notes_stops_the_transcriptions_of_their_meetings() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let note_id = host_note(&fixture.fixture, "Host");
        let hosted = create_meeting(&meetings, &note_id, None, None).expect("hosted");
        let other = create_titled(&meetings, "Other").expect("other");
        let stopped = std::cell::RefCell::new(Vec::new());
        delete_notes_with_their_recordings(
            &meetings,
            &fixture.dir,
            std::slice::from_ref(&note_id),
            &|id| stopped.borrow_mut().push(id.clone()),
            || note_service::delete_note(&fixture.fixture.notes(), &note_id),
        )
        .expect("delete");
        assert_eq!(stopped.into_inner(), vec![hosted.id.clone()]);
        assert!(meetings.get(&other.id).expect("get").is_some());
    }

    #[test]
    fn the_sweep_moves_to_the_trash_only_app_recording_files_of_meetings_that_are_gone() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let kept = create_titled(&meetings, "Kept").expect("kept");
        let gone = MeetingId::generate();
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        let file = |name: String| {
            let path = fixture.dir.join(name);
            std::fs::write(&path, b"RIFF").expect("file");
            path
        };
        let gone_microphone = file(format!("{}.wav", gone.as_str()));
        let gone_system = file(format!("{}-system.wav", gone.as_str()));
        let kept_microphone = file(format!("{}.wav", kept.id.as_str()));
        let kept_system = file(format!("{}-system.wav", kept.id.as_str()));
        let untouched = [
            file("keep.wav".to_owned()),
            // Its own id: on a case-insensitive disk it would name the
            // lowercase file above.
            file(format!(
                "{}.wav",
                MeetingId::generate().as_str().to_uppercase()
            )),
            file(format!("{}-other.wav", gone.as_str())),
            file(format!("{}.wav.bak", gone.as_str())),
            file(format!("{}.txt", gone.as_str())),
        ];
        // A folder with a recording name is not a recording file.
        let folder = fixture
            .dir
            .join(format!("{}.wav", MeetingId::generate().as_str()));
        std::fs::create_dir(&folder).expect("folder");

        let trash = FakeTrash::new();

        let moved = sweep_orphan_recordings(&meetings, &fixture.recorder, &trash).expect("sweep");

        assert_eq!(moved, 2);
        assert!(!gone_microphone.exists() && !gone_system.exists());
        assert!(trash.holds(&gone_microphone) && trash.holds(&gone_system));
        assert!(kept_microphone.exists() && kept_system.exists());
        for path in untouched.iter().chain([&folder]) {
            assert!(path.exists(), "{}", path.display());
            assert!(!trash.holds(path), "{}", path.display());
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_sweep_never_follows_a_symlink() {
        let fixture = RecordingFixture::new();
        let outside = temp_recordings_dir();
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        std::fs::create_dir_all(&outside).expect("outside");
        let target = outside.join("precious.wav");
        std::fs::write(&target, b"RIFF").expect("target");
        let link = fixture
            .dir
            .join(format!("{}.wav", MeetingId::generate().as_str()));
        std::os::unix::fs::symlink(&target, &link).expect("symlink");

        let trash = FakeTrash::new();
        let moved =
            sweep_orphan_recordings(&fixture.meetings(), &fixture.recorder, &trash).expect("sweep");

        assert_eq!(moved, 0);
        assert!(target.exists());
        assert!(link.symlink_metadata().is_ok(), "the link itself stays too");
        let _ = std::fs::remove_dir_all(&outside);
    }

    #[test]
    fn the_sweep_waits_while_a_recording_is_starting_or_live() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let live = create_titled(&meetings, "Live").expect("live");
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        let orphan = fixture
            .dir
            .join(format!("{}.wav", MeetingId::generate().as_str()));
        std::fs::write(&orphan, b"RIFF").expect("file");

        let trash = FakeTrash::new();
        fixture.recorder.reserve(&live.id).expect("reserve");
        assert_eq!(
            sweep_orphan_recordings(&meetings, &fixture.recorder, &trash).expect("starting"),
            0
        );
        fixture.recorder.release(&live.id);
        start_recording(
            &meetings,
            &fixture.recorder,
            live.id.as_str(),
            MeetingKind::Virtual,
            fake_capture,
        )
        .expect("start");
        assert_eq!(
            sweep_orphan_recordings(&meetings, &fixture.recorder, &trash).expect("live"),
            0
        );
        assert!(orphan.exists());

        stop_recording(&meetings, &fixture.recorder, live.id.as_str()).expect("stop");
        assert_eq!(
            sweep_orphan_recordings(&meetings, &fixture.recorder, &trash).expect("idle"),
            1
        );
        assert!(!orphan.exists() && trash.holds(&orphan));
    }

    #[test]
    fn the_sweep_without_a_recordings_folder_does_nothing() {
        let fixture = RecordingFixture::new();
        assert_eq!(
            sweep_orphan_recordings(&fixture.meetings(), &fixture.recorder, &FakeTrash::new())
                .expect("sweep"),
            0
        );
    }

    #[test]
    fn a_trash_failure_is_logged_with_the_meeting_id_and_the_code_only() {
        let id = MeetingId::parse("0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f").expect("id");
        assert_eq!(
            trash_failure_log(&id, &TrashError::new("os_0x80070005")),
            "[autumn] could not move a recording file of meeting \
             0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f to the Trash: os_0x80070005"
        );
    }

    #[test]
    fn a_file_the_trash_refuses_stays_and_the_sweep_goes_on() {
        let fixture = RecordingFixture::new();
        std::fs::create_dir_all(&fixture.dir).expect("dir");
        let file = |id: &MeetingId| {
            let path = fixture.dir.join(format!("{}.wav", id.as_str()));
            std::fs::write(&path, b"RIFF").expect("file");
            path
        };
        // The sweep goes through files in name order: the refused one first.
        let refused = file(&MeetingId::parse("00000000-0000-4000-8000-000000000001").expect("id"));
        let next = file(&MeetingId::parse("ffffffff-ffff-4fff-bfff-fffffffffff1").expect("id"));
        let trash = FakeTrash::refusing(vec![refused.clone()]);

        let moved =
            sweep_orphan_recordings(&fixture.meetings(), &fixture.recorder, &trash).expect("sweep");

        assert_eq!(moved, 1);
        assert!(refused.exists(), "a refused file is never deleted");
        assert!(!trash.holds(&refused));
        assert!(!next.exists() && trash.holds(&next));
    }

    #[test]
    fn validation_limits_are_enforced() {
        let fixture = Fixture::new();
        let meetings = fixture.meetings();
        assert_eq!(
            code(create_titled(&meetings, "   ").expect_err("empty")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(create_titled(&meetings, &"a".repeat(201)).expect_err("long")),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(list_meetings_for_note(&meetings, "not-a-uuid").expect_err("invalid id")),
            ErrorCode::ValidationFailed
        );
        let unknown = NoteId::generate();
        assert_eq!(
            code(list_meetings_for_note(&meetings, unknown.as_str()).expect_err("unknown")),
            ErrorCode::NotFound
        );
        assert_eq!(
            code(
                get_meeting(&meetings, MeetingId::generate().as_str())
                    .expect_err("unknown meeting")
            ),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn starting_twice_is_rejected_and_leaves_the_second_meeting_untouched() {
        let fixture = RecordingFixture::new();
        let meetings = fixture.meetings();
        let first = create_titled(&meetings, "First").expect("create");
        let second = create_titled(&meetings, "Second").expect("create");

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
        let meeting = create_titled(&meetings, "Sprint review").expect("create");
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
        let meeting = create_titled(&meetings, "Early release").expect("create");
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
        let meeting = create_titled(&meetings, "Guards").expect("create");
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
        let meeting = create_titled(&meetings, "Double stop").expect("create");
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

        fn list_for_note(&self, note_id: &NoteId) -> Result<Option<Vec<Meeting>>, AppError> {
            self.inner.list_for_note(note_id)
        }

        fn create(&self, meeting: NewMeeting) -> Result<CreateMeetingOutcome, AppError> {
            self.inner.create(meeting)
        }

        fn create_with_host_note(&self, meeting: NewMeeting) -> Result<Meeting, AppError> {
            self.inner.create_with_host_note(meeting)
        }

        fn rename(
            &self,
            id: &MeetingId,
            title: &NoteTitle,
            now: i64,
        ) -> Result<Option<Meeting>, AppError> {
            self.inner.rename(id, title, now)
        }

        fn update_notes(
            &self,
            id: &MeetingId,
            notes: &MeetingNotes,
            expected_notes_version: i64,
            now: i64,
        ) -> Result<UpdateMeetingNotesOutcome, AppError> {
            self.inner
                .update_notes(id, notes, expected_notes_version, now)
        }

        fn delete(&self, id: &MeetingId) -> Result<DeleteMeetingOutcome, AppError> {
            self.inner.delete(id)
        }

        fn existing_ids(&self, ids: &[MeetingId]) -> Result<Vec<MeetingId>, AppError> {
            self.inner.existing_ids(ids)
        }

        fn ids_in_note_tree(&self, note_id: &NoteId) -> Result<Vec<MeetingId>, AppError> {
            self.inner.ids_in_note_tree(note_id)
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
        let meeting = create_titled(&meetings, "Flaky write").expect("create");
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
        let meeting = create_titled(&meetings, "Starting").expect("create");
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
        let meeting = create_titled(&meetings, "Meter").expect("create");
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
        let meeting = create_titled(&meetings, "Two meters").expect("create");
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
        let meeting = create_titled(&meetings, "Room").expect("create");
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
        let meeting = create_titled(&meetings, "Call").expect("create");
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
        let meeting = create_titled(&meetings, "Mute").expect("create");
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
        let meeting = create_titled(&meetings, "Clock").expect("create");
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
        let meeting = create_titled(&meetings, "Mic only").expect("create");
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
        let meeting = create_titled(&meetings, "Clock").expect("create");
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
        let meeting = create_titled(&meetings, "No mic").expect("create");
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
        let meeting = create_titled(&meetings, "Quit mid call").expect("create");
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
        let meeting = create_titled(&meetings, "Crashed").expect("create");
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
