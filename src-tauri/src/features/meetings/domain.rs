//! Meeting domain: identity, lifecycle states and the transitions between them.
//! A meeting is a note of kind `meeting`; the title is the note's title.

use crate::features::notes::domain::NoteId;
use crate::features::text_rules;
use crate::ipc::error::AppError;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct MeetingId(String);

impl MeetingId {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The meeting id is not valid."))
    }

    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Lifecycle state shown to the user. Stored as `status` plus `paused_at`:
/// a `recording` row with `paused_at` set is `Paused`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeetingStatus {
    Draft,
    Recording,
    Paused,
    Ended,
}

impl MeetingStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Recording => "recording",
            Self::Paused => "paused",
            Self::Ended => "ended",
        }
    }

    pub fn from_stored(status: &str, is_paused: bool) -> Result<Self, AppError> {
        match (status, is_paused) {
            ("draft", false) => Ok(Self::Draft),
            ("recording", false) => Ok(Self::Recording),
            ("recording", true) => Ok(Self::Paused),
            ("ended", false) => Ok(Self::Ended),
            _ => Err(AppError::internal("A stored meeting status is not valid.")),
        }
    }
}

/// Lifecycle events. Each accepted event is one conditional SQL update.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeetingEvent {
    Start,
    Pause,
    Resume,
    ToggleMute,
    Stop,
}

/// The status an event leads to, or `None` when the event is not allowed in
/// `status`. Muting is allowed while the recording runs or is paused.
pub fn next_status(status: MeetingStatus, event: MeetingEvent) -> Option<MeetingStatus> {
    use MeetingEvent as E;
    use MeetingStatus as S;
    match (status, event) {
        (S::Draft, E::Start) => Some(S::Recording),
        (S::Recording, E::Pause) => Some(S::Paused),
        (S::Paused, E::Resume) => Some(S::Recording),
        (S::Recording | S::Paused, E::ToggleMute) => Some(status),
        (S::Recording | S::Paused, E::Stop) => Some(S::Ended),
        _ => None,
    }
}

/// Validation error for an event refused in `status`. Copy is written to be shown.
pub fn invalid_transition(status: MeetingStatus, event: MeetingEvent) -> AppError {
    let message = match (status, event) {
        (MeetingStatus::Ended, _) => "This meeting has already ended.",
        (MeetingStatus::Recording | MeetingStatus::Paused, MeetingEvent::Start) => {
            "This meeting is already being recorded."
        }
        (MeetingStatus::Draft, MeetingEvent::Start) => "This meeting cannot be started.",
        (MeetingStatus::Paused, MeetingEvent::Pause) => "The recording is already paused.",
        (MeetingStatus::Recording, MeetingEvent::Resume) => "The recording is not paused.",
        (MeetingStatus::Draft, _) => "Start the recording first.",
        (MeetingStatus::Recording | MeetingStatus::Paused, _) => {
            "This action is not allowed right now."
        }
    };
    AppError::validation(message)
}

/// A meeting as stored. `active_ms` excludes paused time; while the recording
/// runs, the elapsed time also includes `now - running_since`.
#[derive(Debug, Clone)]
pub struct Meeting {
    pub id: MeetingId,
    pub title: String,
    pub status: MeetingStatus,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// The meeting's note. `None` only for rows whose note is gone.
    pub note_id: Option<NoteId>,
    /// File name of the WAV recording inside the recordings folder (no directory).
    pub recording_file: Option<String>,
    pub active_ms: i64,
    /// Start of the running segment, `None` while draft, paused or ended.
    pub running_since: Option<i64>,
    pub is_muted: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub version: i64,
}

#[derive(Debug, Clone)]
pub struct MeetingSegment {
    pub position: i64,
    pub start_ms: i64,
    pub end_ms: i64,
    pub speaker: Option<String>,
    pub text: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc::error::ErrorCode;

    #[test]
    fn the_happy_path_walks_draft_recording_paused_recording_ended() {
        let mut status = MeetingStatus::Draft;
        for (event, expected) in [
            (MeetingEvent::Start, MeetingStatus::Recording),
            (MeetingEvent::Pause, MeetingStatus::Paused),
            (MeetingEvent::Resume, MeetingStatus::Recording),
            (MeetingEvent::Stop, MeetingStatus::Ended),
        ] {
            status = next_status(status, event).expect("allowed");
            assert_eq!(status, expected);
        }
    }

    #[test]
    fn invalid_transitions_are_rejected_with_validation_failed() {
        let cases = [
            (MeetingStatus::Draft, MeetingEvent::Pause),
            (MeetingStatus::Draft, MeetingEvent::Resume),
            (MeetingStatus::Draft, MeetingEvent::Stop),
            (MeetingStatus::Draft, MeetingEvent::ToggleMute),
            (MeetingStatus::Recording, MeetingEvent::Start),
            (MeetingStatus::Recording, MeetingEvent::Resume),
            (MeetingStatus::Paused, MeetingEvent::Pause),
            (MeetingStatus::Paused, MeetingEvent::Start),
            (MeetingStatus::Ended, MeetingEvent::Start),
            (MeetingStatus::Ended, MeetingEvent::Stop),
            (MeetingStatus::Ended, MeetingEvent::Resume),
            (MeetingStatus::Ended, MeetingEvent::ToggleMute),
        ];
        for (status, event) in cases {
            assert_eq!(next_status(status, event), None, "{status:?} {event:?}");
            assert_eq!(
                invalid_transition(status, event).code,
                ErrorCode::ValidationFailed,
                "{status:?} {event:?}"
            );
        }
    }

    #[test]
    fn mute_keeps_the_status_while_recording_or_paused() {
        assert_eq!(
            next_status(MeetingStatus::Recording, MeetingEvent::ToggleMute),
            Some(MeetingStatus::Recording)
        );
        assert_eq!(
            next_status(MeetingStatus::Paused, MeetingEvent::ToggleMute),
            Some(MeetingStatus::Paused)
        );
    }

    #[test]
    fn stored_status_and_pause_flag_map_to_the_four_states() {
        assert_eq!(
            MeetingStatus::from_stored("draft", false).unwrap(),
            MeetingStatus::Draft
        );
        assert_eq!(
            MeetingStatus::from_stored("recording", false).unwrap(),
            MeetingStatus::Recording
        );
        assert_eq!(
            MeetingStatus::from_stored("recording", true).unwrap(),
            MeetingStatus::Paused
        );
        assert_eq!(
            MeetingStatus::from_stored("ended", false).unwrap(),
            MeetingStatus::Ended
        );
        assert!(MeetingStatus::from_stored("draft", true).is_err());
        assert!(MeetingStatus::from_stored("ended", true).is_err());
    }
}
