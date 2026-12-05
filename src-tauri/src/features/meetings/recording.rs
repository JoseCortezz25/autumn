//! Recording state for meetings. The recorder owns at most one active recording
//! (a microphone track plus an optional system-audio track, on one clock); it
//! never touches the database.

use super::adapters::audio_capture::{ActiveCapture, CaptureControl, RecordingClock};
use super::domain::{AudioSource, MeetingId};
use crate::ipc::error::AppError;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Readers within this window of the previous level read share its result.
/// The page and the floating popup both poll the meter (about every 110 ms);
/// each read drains the held levels, so without sharing they would split the
/// levels between them and both meters would flicker.
pub const SHARED_LEVEL_READ_WINDOW: Duration = Duration::from_millis(80);

/// Live levels of the tracks of a recording, each 0..=1 on the meter's dB scale
/// (see `audio_capture::perceptual_level`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TrackLevels {
    pub microphone: f32,
    /// `None` when system audio is not being recorded (in person, or unavailable).
    pub system: Option<f32>,
    /// The recorded, unmuted system track has delivered only exact digital
    /// zeros for a while: the tap is most likely denied the "System Audio
    /// Recording" permission. Never set for quiet but real audio.
    pub is_system_audio_silent: bool,
}

struct LevelRead {
    meeting_id: MeetingId,
    at: Instant,
    levels: TrackLevels,
}

/// Folder under the app-data directory that holds the recording files.
pub const RECORDINGS_DIR_NAME: &str = "recordings";
const RECORDING_EXTENSION: &str = "wav";
const MAX_RECORDING_FILE_CHARS: usize = 128;

/// `<meeting-id>.wav` for the microphone and `<meeting-id>-system.wav` for system
/// audio: the only file names a meeting's recording can have.
pub fn recording_file_name(meeting_id: &MeetingId, source: AudioSource) -> String {
    match source {
        AudioSource::Microphone => format!("{}.{RECORDING_EXTENSION}", meeting_id.as_str()),
        AudioSource::System => format!("{}-system.{RECORDING_EXTENSION}", meeting_id.as_str()),
    }
}

/// Joins a stored file name onto the recordings folder. Only plain names made of
/// ASCII letters, digits and hyphens plus the `.wav` extension are accepted, so the
/// result can never leave the folder.
pub fn safe_recording_path(recordings_dir: &Path, file_name: &str) -> Result<PathBuf, AppError> {
    let suffix = format!(".{RECORDING_EXTENSION}");
    let stem = file_name.strip_suffix(suffix.as_str()).unwrap_or_default();
    let is_valid = !stem.is_empty()
        && file_name.chars().count() <= MAX_RECORDING_FILE_CHARS
        && stem
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-');
    if !is_valid {
        return Err(AppError::validation(
            "The recording file name is not valid.",
        ));
    }
    Ok(recordings_dir.join(file_name))
}

pub struct ActiveRecording {
    pub meeting_id: MeetingId,
    /// Shared by both tracks: pausing it pauses the whole recording.
    pub clock: Arc<RecordingClock>,
    pub microphone: ActiveCapture,
    /// `None` when system audio could not be opened (microphone-only recording).
    pub system: Option<ActiveCapture>,
}

impl ActiveRecording {
    fn controls(&self) -> RecordingControls {
        RecordingControls {
            clock: self.clock.clone(),
            microphone: self.microphone.control(),
            system: self.system.as_ref().map(ActiveCapture::control),
        }
    }
}

/// Handles the use cases need on a running recording: the shared pause and the
/// per-track mute and level.
pub struct RecordingControls {
    pub clock: Arc<RecordingClock>,
    pub microphone: Arc<CaptureControl>,
    pub system: Option<Arc<CaptureControl>>,
}

impl RecordingControls {
    /// The track of `source`, `None` for system audio that is not being recorded.
    pub fn track(&self, source: AudioSource) -> Option<&Arc<CaptureControl>> {
        match source {
            AudioSource::Microphone => Some(&self.microphone),
            AudioSource::System => self.system.as_ref(),
        }
    }
}

enum Slot {
    Idle,
    /// Claimed before any device work, so two starts can never race.
    Starting(MeetingId),
    Recording(Box<ActiveRecording>),
}

pub struct MeetingRecorder {
    recordings_dir: PathBuf,
    slot: Mutex<Slot>,
    last_level_read: Mutex<Option<LevelRead>>,
}

impl MeetingRecorder {
    pub fn new(recordings_dir: PathBuf) -> Self {
        Self {
            recordings_dir,
            slot: Mutex::new(Slot::Idle),
            last_level_read: Mutex::new(None),
        }
    }

    /// The levels read for `meeting_id` less than `SHARED_LEVEL_READ_WINDOW`
    /// before `now`, if any.
    pub fn recent_levels(&self, meeting_id: &MeetingId, now: Instant) -> Option<TrackLevels> {
        let last = self.last_level_read.lock().ok()?;
        last.as_ref()
            .filter(|read| {
                read.meeting_id == *meeting_id
                    && now.saturating_duration_since(read.at) < SHARED_LEVEL_READ_WINDOW
            })
            .map(|read| read.levels)
    }

    /// Records a fresh level read so readers within the window share it.
    pub fn remember_levels(&self, meeting_id: &MeetingId, now: Instant, levels: TrackLevels) {
        if let Ok(mut last) = self.last_level_read.lock() {
            *last = Some(LevelRead {
                meeting_id: meeting_id.clone(),
                at: now,
                levels,
            });
        }
    }

    pub fn recordings_dir(&self) -> &Path {
        &self.recordings_dir
    }

    /// Claims the single recording slot for `meeting_id`.
    pub fn reserve(&self, meeting_id: &MeetingId) -> Result<(), AppError> {
        let mut slot = self.lock()?;
        match *slot {
            Slot::Idle => {
                *slot = Slot::Starting(meeting_id.clone());
                Ok(())
            }
            Slot::Starting(_) | Slot::Recording(_) => Err(already_in_progress()),
        }
    }

    /// Gives the slot back after a failed start. No-op for other meetings.
    pub fn release(&self, meeting_id: &MeetingId) {
        if let Ok(mut slot) = self.lock()
            && matches!(&*slot, Slot::Starting(reserved) if reserved == meeting_id)
        {
            *slot = Slot::Idle;
        }
    }

    /// Moves a reserved slot to `Recording`. The capture is dropped on error.
    pub fn activate(&self, recording: ActiveRecording) -> Result<(), AppError> {
        let mut slot = self.lock()?;
        match &*slot {
            Slot::Starting(reserved) if *reserved == recording.meeting_id => {
                *slot = Slot::Recording(Box::new(recording));
                Ok(())
            }
            _ => Err(AppError::internal("The recording slot was not reserved.")),
        }
    }

    /// Removes the active recording of `meeting_id` so the caller can finish it.
    /// `None` when the slot holds nothing for this meeting (for example after an
    /// earlier stop already took it). A start still in flight is refused instead,
    /// so a stop can never end a meeting whose capture is not running yet.
    pub fn take(&self, meeting_id: &MeetingId) -> Result<Option<ActiveRecording>, AppError> {
        let mut slot = self.lock()?;
        match &*slot {
            Slot::Starting(reserved) if reserved == meeting_id => return Err(still_starting()),
            Slot::Recording(active) if active.meeting_id == *meeting_id => {}
            _ => return Ok(None),
        }
        match std::mem::replace(&mut *slot, Slot::Idle) {
            Slot::Recording(active) => Ok(Some(*active)),
            _ => Ok(None),
        }
    }

    /// Pause, mute and level handles of the running recording of `meeting_id`.
    pub fn controls_for(&self, meeting_id: &MeetingId) -> Result<RecordingControls, AppError> {
        let slot = self.lock()?;
        match &*slot {
            Slot::Recording(active) if active.meeting_id == *meeting_id => Ok(active.controls()),
            _ => Err(not_recording()),
        }
    }

    /// The meeting whose recording is running, if any.
    pub fn active_meeting_id(&self) -> Option<MeetingId> {
        match &*self.lock().ok()? {
            Slot::Recording(active) => Some(active.meeting_id.clone()),
            Slot::Idle | Slot::Starting(_) => None,
        }
    }

    /// True while `meeting_id` is starting, running or paused in this
    /// recorder. An unreadable slot counts as holding it.
    pub fn holds(&self, meeting_id: &MeetingId) -> bool {
        match self.lock() {
            Ok(slot) => match &*slot {
                Slot::Idle => false,
                Slot::Starting(id) => id == meeting_id,
                Slot::Recording(active) => active.meeting_id == *meeting_id,
            },
            Err(_) => true,
        }
    }

    /// True while a recording is starting, running or paused. An unreadable
    /// slot counts as busy, so callers err on the side of "do not interrupt".
    pub fn is_busy(&self) -> bool {
        match self.lock() {
            Ok(slot) => !matches!(&*slot, Slot::Idle),
            Err(_) => true,
        }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Slot>, AppError> {
        self.slot
            .lock()
            .map_err(|_| AppError::internal("The recorder state is unavailable."))
    }
}

pub fn already_in_progress() -> AppError {
    AppError::validation("A meeting is already being recorded. Stop it before starting another.")
}

pub fn not_recording() -> AppError {
    AppError::validation("The meeting is not being recorded.")
}

fn still_starting() -> AppError {
    AppError::validation("The recording is still starting. Try again in a moment.")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc::error::ErrorCode;

    fn detached_recording(id: &MeetingId) -> ActiveRecording {
        let clock = Arc::new(RecordingClock::default());
        ActiveRecording {
            meeting_id: id.clone(),
            microphone: ActiveCapture::detached(clock.clone()),
            system: None,
            clock,
        }
    }

    fn recorder() -> MeetingRecorder {
        MeetingRecorder::new(PathBuf::from("/unused/recordings"))
    }

    #[test]
    fn recording_file_names_are_the_meeting_id_per_source_and_stay_safe() {
        let id = MeetingId::parse("8f1c2d3e-4a5b-4c6d-8e7f-900112233445").expect("id");
        let microphone = recording_file_name(&id, AudioSource::Microphone);
        let system = recording_file_name(&id, AudioSource::System);
        assert_eq!(microphone, "8f1c2d3e-4a5b-4c6d-8e7f-900112233445.wav");
        assert_eq!(system, "8f1c2d3e-4a5b-4c6d-8e7f-900112233445-system.wav");
        let dir = Path::new("/data/recordings");
        assert!(safe_recording_path(dir, &microphone).is_ok());
        assert!(safe_recording_path(dir, &system).is_ok());
    }

    #[test]
    fn safe_path_accepts_plain_recording_names() {
        let dir = Path::new("/data/recordings");
        let path =
            safe_recording_path(dir, "8f1c2d3e-4a5b-4c6d-8e7f-900112233445.wav").expect("path");
        assert_eq!(path, dir.join("8f1c2d3e-4a5b-4c6d-8e7f-900112233445.wav"));
    }

    #[test]
    fn safe_path_rejects_anything_that_could_leave_the_folder() {
        let dir = Path::new("/data/recordings");
        for name in [
            "",
            ".wav",
            "../escape.wav",
            "nested/file.wav",
            "nested\\file.wav",
            "file.mp3",
            "file.wav.exe",
            "/absolute.wav",
            "dots..here.wav",
        ] {
            let error = safe_recording_path(dir, name).expect_err(name);
            assert_eq!(error.code, ErrorCode::ValidationFailed, "{name}");
        }
    }

    #[test]
    fn a_second_reservation_is_rejected_for_any_meeting() {
        let recorder = recorder();
        let first = MeetingId::generate();
        let second = MeetingId::generate();
        recorder.reserve(&first).expect("first reserve");
        assert_eq!(
            recorder.reserve(&first).expect_err("same meeting").code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            recorder.reserve(&second).expect_err("other meeting").code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn release_frees_the_slot_for_the_reserved_meeting_only() {
        let recorder = recorder();
        let reserved = MeetingId::generate();
        recorder.reserve(&reserved).expect("reserve");
        recorder.release(&MeetingId::generate());
        assert!(recorder.reserve(&reserved).is_err());
        recorder.release(&reserved);
        recorder.reserve(&reserved).expect("slot is free again");
    }

    #[test]
    fn take_without_an_active_recording_returns_nothing() {
        let recorder = recorder();
        let id = MeetingId::generate();
        assert!(recorder.take(&id).expect("take").is_none());
        assert!(recorder.active_meeting_id().is_none());
    }

    #[test]
    fn activate_then_take_hands_back_the_same_meeting() {
        let recorder = recorder();
        let id = MeetingId::generate();
        recorder.reserve(&id).expect("reserve");
        recorder
            .activate(detached_recording(&id))
            .expect("activate");
        assert_eq!(recorder.active_meeting_id().as_ref(), Some(&id));
        assert!(
            recorder
                .take(&MeetingId::generate())
                .expect("other")
                .is_none()
        );
        let active = recorder.take(&id).expect("take").expect("active");
        assert_eq!(active.meeting_id, id);
        assert!(recorder.active_meeting_id().is_none());
        assert!(recorder.take(&id).expect("second take").is_none());
    }

    #[test]
    fn take_during_a_start_is_refused_and_keeps_the_reservation() {
        let recorder = recorder();
        let id = MeetingId::generate();
        recorder.reserve(&id).expect("reserve");
        assert_eq!(
            recorder.take(&id).err().expect("still starting").code,
            ErrorCode::ValidationFailed
        );
        recorder.release(&id);
        recorder
            .reserve(&id)
            .expect("reservation was kept until release");
    }
}
