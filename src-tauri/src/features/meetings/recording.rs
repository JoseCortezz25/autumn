//! Recording state for meetings. The recorder owns at most one active recording
//! (one microphone, one file at a time); it never touches the database.

use super::adapters::audio_capture::ActiveCapture;
use super::adapters::audio_capture::CaptureControl;
use super::domain::MeetingId;
use crate::ipc::error::AppError;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

/// Folder under the app-data directory that holds the recording files.
pub const RECORDINGS_DIR_NAME: &str = "recordings";
const RECORDING_EXTENSION: &str = "wav";
const MAX_RECORDING_FILE_CHARS: usize = 128;

/// `<meeting-id>.wav`: the only file name a meeting's recording can have.
pub fn recording_file_name(meeting_id: &MeetingId) -> String {
    format!("{}.{RECORDING_EXTENSION}", meeting_id.as_str())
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
    pub capture: ActiveCapture,
}

enum Slot {
    Idle,
    /// Claimed before any device work, so two starts can never race.
    Starting(MeetingId),
    Recording(ActiveRecording),
}

pub struct MeetingRecorder {
    recordings_dir: PathBuf,
    slot: Mutex<Slot>,
}

impl MeetingRecorder {
    pub fn new(recordings_dir: PathBuf) -> Self {
        Self {
            recordings_dir,
            slot: Mutex::new(Slot::Idle),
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
                *slot = Slot::Recording(recording);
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
            Slot::Recording(active) => Ok(Some(active)),
            _ => Ok(None),
        }
    }

    /// Pause and mute flags of the running recording of `meeting_id`.
    pub fn control_for(&self, meeting_id: &MeetingId) -> Result<Arc<CaptureControl>, AppError> {
        let slot = self.lock()?;
        match &*slot {
            Slot::Recording(active) if active.meeting_id == *meeting_id => {
                Ok(active.capture.control())
            }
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

    fn recorder() -> MeetingRecorder {
        MeetingRecorder::new(PathBuf::from("/unused/recordings"))
    }

    #[test]
    fn recording_file_name_is_the_meeting_id_with_wav_extension() {
        let id = MeetingId::parse("8f1c2d3e-4a5b-4c6d-8e7f-900112233445").expect("id");
        assert_eq!(
            recording_file_name(&id),
            "8f1c2d3e-4a5b-4c6d-8e7f-900112233445.wav"
        );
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
            .activate(ActiveRecording {
                meeting_id: id.clone(),
                capture: ActiveCapture::detached(),
            })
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
