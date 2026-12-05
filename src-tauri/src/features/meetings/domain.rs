//! Meeting domain: identity, lifecycle states and the transitions between them.
//! A meeting is a block hosted by an ordinary note (contract §14): it owns its
//! title, its own Markdown notes (the "mini notes") and its transcript.

use crate::features::notes::domain::NoteId;
use crate::features::text_rules;
use crate::ipc::error::AppError;

/// Title given to a meeting created without one (the block can be renamed).
pub const DEFAULT_MEETING_TITLE: &str = "Meeting";

/// Upper bound of a meeting's own notes, in UTF-8 bytes (contract §14).
pub const MAX_MEETING_NOTES_BYTES: usize = 262_144;

/// A meeting's own notes: Markdown, at most `MAX_MEETING_NOTES_BYTES`, no NUL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MeetingNotes(String);

impl MeetingNotes {
    pub fn parse(raw: String) -> Result<Self, AppError> {
        if raw.len() > MAX_MEETING_NOTES_BYTES {
            return Err(AppError::validation("The meeting notes are too long."));
        }
        if raw.contains('\0') {
            return Err(AppError::validation(
                "The meeting notes contain invalid characters.",
            ));
        }
        Ok(Self(raw))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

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

/// The two audio tracks of a meeting: the microphone ("You") and the system
/// output ("Others": the other participants of a call). Each has its own WAV
/// file and mute flag; transcript segments say which one they came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AudioSource {
    Microphone,
    System,
}

impl AudioSource {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Microphone => "microphone",
            Self::System => "system",
        }
    }

    pub fn from_stored(raw: &str) -> Result<Self, AppError> {
        match raw {
            "microphone" => Ok(Self::Microphone),
            "system" => Ok(Self::System),
            _ => Err(AppError::internal("A stored audio source is not valid.")),
        }
    }
}

/// Where the meeting happens, chosen before its recording starts. It decides
/// which tracks are recorded: a call needs the other participants (system
/// audio); a meeting in a room hears everyone through the microphone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum MeetingKind {
    /// Everyone is in the same room: microphone only.
    InPerson,
    /// A call (Teams, Meet, Zoom...): microphone plus system audio.
    Virtual,
}

impl MeetingKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InPerson => "in_person",
            Self::Virtual => "virtual",
        }
    }

    pub fn from_stored(raw: &str) -> Result<Self, AppError> {
        match raw {
            "in_person" => Ok(Self::InPerson),
            "virtual" => Ok(Self::Virtual),
            _ => Err(AppError::internal("A stored meeting kind is not valid.")),
        }
    }

    /// True when the recording opens the system-audio capture ("Others").
    pub const fn records_system_audio(self) -> bool {
        matches!(self, Self::Virtual)
    }
}

/// Lifecycle events. Each accepted event is one conditional SQL update.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeetingEvent {
    Start,
    Pause,
    Resume,
    ToggleMute(AudioSource),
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
        (S::Recording | S::Paused, E::ToggleMute(_)) => Some(status),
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
    /// Chosen at the start of the recording; `Virtual` until then.
    pub kind: MeetingKind,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// The note that hosts the meeting's block.
    pub note_id: NoteId,
    /// The meeting's own Markdown notes ("mini notes"), not the host's content.
    pub notes: String,
    /// Optimistic-concurrency revision of `notes` only. `version` also moves
    /// with every recording control, so the notes have their own guard.
    pub notes_version: i64,
    /// File name of the microphone WAV inside the recordings folder (no directory).
    /// A legacy single-track recording is this microphone track.
    pub recording_file: Option<String>,
    /// File name of the system-audio WAV, `None` when system audio was not recorded.
    pub system_recording_file: Option<String>,
    pub active_ms: i64,
    /// Start of the running segment, `None` while draft, paused or ended.
    pub running_since: Option<i64>,
    pub is_microphone_muted: bool,
    pub is_system_muted: bool,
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
    pub source: AudioSource,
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
            (
                MeetingStatus::Draft,
                MeetingEvent::ToggleMute(AudioSource::Microphone),
            ),
            (MeetingStatus::Recording, MeetingEvent::Start),
            (MeetingStatus::Recording, MeetingEvent::Resume),
            (MeetingStatus::Paused, MeetingEvent::Pause),
            (MeetingStatus::Paused, MeetingEvent::Start),
            (MeetingStatus::Ended, MeetingEvent::Start),
            (MeetingStatus::Ended, MeetingEvent::Stop),
            (MeetingStatus::Ended, MeetingEvent::Resume),
            (
                MeetingStatus::Ended,
                MeetingEvent::ToggleMute(AudioSource::Microphone),
            ),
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
            next_status(
                MeetingStatus::Recording,
                MeetingEvent::ToggleMute(AudioSource::Microphone)
            ),
            Some(MeetingStatus::Recording)
        );
        assert_eq!(
            next_status(
                MeetingStatus::Paused,
                MeetingEvent::ToggleMute(AudioSource::System)
            ),
            Some(MeetingStatus::Paused)
        );
    }

    #[test]
    fn audio_sources_round_trip_through_storage() {
        for source in [AudioSource::Microphone, AudioSource::System] {
            assert_eq!(AudioSource::from_stored(source.as_str()).unwrap(), source);
        }
        assert!(AudioSource::from_stored("speaker").is_err());
    }

    #[test]
    fn meeting_kinds_round_trip_and_only_calls_record_system_audio() {
        for kind in [MeetingKind::InPerson, MeetingKind::Virtual] {
            assert_eq!(MeetingKind::from_stored(kind.as_str()).unwrap(), kind);
        }
        assert!(MeetingKind::from_stored("hybrid").is_err());
        assert!(MeetingKind::Virtual.records_system_audio());
        assert!(!MeetingKind::InPerson.records_system_audio());
    }

    #[test]
    fn meeting_notes_accept_the_limit_and_refuse_more_or_nul() {
        assert!(MeetingNotes::parse("a".repeat(MAX_MEETING_NOTES_BYTES)).is_ok());
        assert_eq!(
            MeetingNotes::parse("a".repeat(MAX_MEETING_NOTES_BYTES + 1))
                .err()
                .map(|error| error.code),
            Some(ErrorCode::ValidationFailed)
        );
        assert!(MeetingNotes::parse("a\0b".to_owned()).is_err());
        assert_eq!(
            MeetingNotes::parse("- item".to_owned())
                .expect("ok")
                .as_str(),
            "- item"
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
