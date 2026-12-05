//! IPC contracts for meetings (camelCase JSON).

use super::domain::{AudioSource, Meeting, MeetingKind, MeetingSegment};
use super::ports::MeetingDetail;
use super::recording::TrackLevels;
use serde::{Deserialize, Serialize};

/// Creates a draft meeting hosted by an existing note. A missing or blank
/// title becomes the default title; a missing kind is `virtual`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateMeetingRequest {
    pub note_id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub kind: Option<MeetingKindDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameMeetingRequest {
    pub meeting_id: String,
    pub title: String,
}

/// Replaces the meeting's own notes, guarded by its `notesVersion`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateMeetingNotesRequest {
    pub meeting_id: String,
    pub notes: String,
    pub expected_notes_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeetingIdRequest {
    pub meeting_id: String,
}

/// Meeting kind on the wire: `inPerson` (microphone only) or `virtual` (a call:
/// microphone plus system audio).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MeetingKindDto {
    InPerson,
    Virtual,
}

impl From<MeetingKindDto> for MeetingKind {
    fn from(kind: MeetingKindDto) -> Self {
        match kind {
            MeetingKindDto::InPerson => Self::InPerson,
            MeetingKindDto::Virtual => Self::Virtual,
        }
    }
}

impl From<MeetingKind> for MeetingKindDto {
    fn from(kind: MeetingKind) -> Self {
        match kind {
            MeetingKind::InPerson => Self::InPerson,
            MeetingKind::Virtual => Self::Virtual,
        }
    }
}

/// Starts the recording of a draft meeting as the chosen kind.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartRecordingRequest {
    pub meeting_id: String,
    pub kind: MeetingKindDto,
}

/// Audio track named on the wire: `microphone` ("You") or `system` ("Others").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AudioSourceDto {
    Microphone,
    System,
}

impl From<AudioSourceDto> for AudioSource {
    fn from(source: AudioSourceDto) -> Self {
        match source {
            AudioSourceDto::Microphone => Self::Microphone,
            AudioSourceDto::System => Self::System,
        }
    }
}

impl From<AudioSource> for AudioSourceDto {
    fn from(source: AudioSource) -> Self {
        match source {
            AudioSource::Microphone => Self::Microphone,
            AudioSource::System => Self::System,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToggleMuteRequest {
    pub meeting_id: String,
    pub source: AudioSourceDto,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NoteIdRequest {
    pub note_id: String,
}

/// Payload of the `meeting-changed` invalidation event.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingChangedDto {
    pub meeting_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingDto {
    pub id: String,
    pub title: String,
    /// `draft`, `recording`, `paused` or `ended`.
    pub status: &'static str,
    /// `inPerson` or `virtual`; `virtual` until the recording starts.
    pub kind: MeetingKindDto,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// The note that hosts the meeting's block.
    pub note_id: String,
    /// The meeting's own Markdown notes (not the host note's content).
    pub notes: String,
    /// Revision of `notes`, for `update_meeting_notes`.
    pub notes_version: i64,
    /// Microphone recording file name only (never a path), or `null` before the first recording.
    pub recording_file: Option<String>,
    /// System-audio file name only, or `null` when system audio was not recorded.
    pub system_recording_file: Option<String>,
    /// Milliseconds recorded before the running segment (excludes paused time).
    pub active_ms: i64,
    /// Start of the running segment, or `null` while draft, paused or ended.
    pub running_since: Option<i64>,
    pub is_microphone_muted: bool,
    pub is_system_muted: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub version: i64,
}

impl From<Meeting> for MeetingDto {
    fn from(meeting: Meeting) -> Self {
        Self {
            id: meeting.id.as_str().to_owned(),
            title: meeting.title,
            status: meeting.status.as_str(),
            kind: meeting.kind.into(),
            started_at: meeting.started_at,
            ended_at: meeting.ended_at,
            note_id: meeting.note_id.as_str().to_owned(),
            notes: meeting.notes,
            notes_version: meeting.notes_version,
            recording_file: meeting.recording_file,
            system_recording_file: meeting.system_recording_file,
            active_ms: meeting.active_ms,
            running_since: meeting.running_since,
            is_microphone_muted: meeting.is_microphone_muted,
            is_system_muted: meeting.is_system_muted,
            created_at: meeting.created_at,
            updated_at: meeting.updated_at,
            version: meeting.version,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingSegmentDto {
    pub position: i64,
    pub start_ms: i64,
    pub end_ms: i64,
    pub speaker: Option<String>,
    /// The track the line was heard on: `microphone` or `system`.
    pub source: AudioSourceDto,
    pub text: String,
}

impl From<MeetingSegment> for MeetingSegmentDto {
    fn from(segment: MeetingSegment) -> Self {
        Self {
            position: segment.position,
            start_ms: segment.start_ms,
            end_ms: segment.end_ms,
            speaker: segment.speaker,
            source: segment.source.into(),
            text: segment.text,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingDetailDto {
    pub meeting: MeetingDto,
    pub segments: Vec<MeetingSegmentDto>,
}

impl From<MeetingDetail> for MeetingDetailDto {
    fn from(detail: MeetingDetail) -> Self {
        Self {
            meeting: MeetingDto::from(detail.meeting),
            segments: detail
                .segments
                .into_iter()
                .map(MeetingSegmentDto::from)
                .collect(),
        }
    }
}

/// Voice-meter levels per track since the last read, each 0..=1 (0 while
/// paused or muted): the loudest chunk's RMS on a dB scale, -60 dBFS (0) to
/// 0 dBFS (1); see `audio_capture::perceptual_level`. `system` is `null` when
/// system audio is not recorded.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingLevelDto {
    pub microphone: f32,
    pub system: Option<f32>,
    /// The call-audio track records only exact digital silence (most likely
    /// the "System Audio Recording" permission is missing).
    pub is_system_audio_silent: bool,
}

impl From<TrackLevels> for MeetingLevelDto {
    fn from(levels: TrackLevels) -> Self {
        Self {
            microphone: levels.microphone,
            system: levels.system,
            is_system_audio_silent: levels.is_system_audio_silent,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::meetings::domain::{MeetingId, MeetingStatus};
    use crate::features::notes::domain::NoteId;
    use serde_json::json;

    #[test]
    fn toggle_mute_request_reads_camel_case_and_known_sources_only() {
        let request: ToggleMuteRequest = serde_json::from_value(json!({
            "meetingId": "8f1c2d3e-4a5b-4c6d-8e7f-900112233445",
            "source": "system"
        }))
        .expect("parse");
        assert_eq!(request.source, AudioSourceDto::System);
        assert_eq!(AudioSource::from(request.source), AudioSource::System);
        assert!(
            serde_json::from_value::<ToggleMuteRequest>(json!({
                "meetingId": "x",
                "source": "speaker"
            }))
            .is_err()
        );
        assert!(serde_json::from_value::<ToggleMuteRequest>(json!({ "meetingId": "x" })).is_err());
    }

    #[test]
    fn meeting_and_segment_dtos_serialize_per_source_fields_in_camel_case() {
        let meeting = MeetingDto::from(Meeting {
            id: MeetingId::from_stored("m".to_owned()),
            title: "Sync".to_owned(),
            status: MeetingStatus::Recording,
            kind: MeetingKind::InPerson,
            started_at: Some(1),
            ended_at: None,
            note_id: NoteId::from_stored("n".to_owned()),
            notes: "- todo".to_owned(),
            notes_version: 3,
            recording_file: Some("m.wav".to_owned()),
            system_recording_file: Some("m-system.wav".to_owned()),
            active_ms: 0,
            running_since: Some(1),
            is_microphone_muted: true,
            is_system_muted: false,
            created_at: 1,
            updated_at: 1,
            version: 2,
        });
        let value = serde_json::to_value(&meeting).expect("serialize");
        assert_eq!(value["systemRecordingFile"], json!("m-system.wav"));
        assert_eq!(value["isMicrophoneMuted"], json!(true));
        assert_eq!(value["isSystemMuted"], json!(false));
        assert!(value.get("isMuted").is_none());
        assert_eq!(value["kind"], json!("inPerson"));
        assert_eq!(value["noteId"], json!("n"));
        assert_eq!(value["notes"], json!("- todo"));
        assert_eq!(value["notesVersion"], json!(3));

        let segment = MeetingSegmentDto::from(MeetingSegment {
            position: 0,
            start_ms: 0,
            end_ms: 900,
            speaker: None,
            source: AudioSource::System,
            text: "hi".to_owned(),
        });
        let value = serde_json::to_value(&segment).expect("serialize");
        assert_eq!(value["source"], json!("system"));
        assert_eq!(value["startMs"], json!(0));
    }

    #[test]
    fn start_request_reads_the_two_kinds_and_rejects_others() {
        let request: StartRecordingRequest = serde_json::from_value(json!({
            "meetingId": "8f1c2d3e-4a5b-4c6d-8e7f-900112233445",
            "kind": "inPerson"
        }))
        .expect("parse");
        assert_eq!(MeetingKind::from(request.kind), MeetingKind::InPerson);
        let request: StartRecordingRequest =
            serde_json::from_value(json!({ "meetingId": "x", "kind": "virtual" })).expect("parse");
        assert_eq!(MeetingKind::from(request.kind), MeetingKind::Virtual);
        assert!(
            serde_json::from_value::<StartRecordingRequest>(
                json!({ "meetingId": "x", "kind": "hybrid" })
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<StartRecordingRequest>(json!({ "meetingId": "x" })).is_err()
        );
    }

    #[test]
    fn create_rename_and_notes_requests_read_camel_case_and_reject_unknown_fields() {
        let minimal: CreateMeetingRequest =
            serde_json::from_value(json!({ "noteId": "n" })).expect("parse");
        assert_eq!(
            (minimal.note_id.as_str(), minimal.title, minimal.kind),
            ("n", None, None)
        );
        let full: CreateMeetingRequest =
            serde_json::from_value(json!({ "noteId": "n", "title": "Sync", "kind": "inPerson" }))
                .expect("parse");
        assert_eq!(full.title.as_deref(), Some("Sync"));
        assert_eq!(full.kind, Some(MeetingKindDto::InPerson));
        assert!(serde_json::from_value::<CreateMeetingRequest>(json!({ "title": "x" })).is_err());

        let rename: RenameMeetingRequest =
            serde_json::from_value(json!({ "meetingId": "m", "title": "T" })).expect("parse");
        assert_eq!(
            (rename.meeting_id.as_str(), rename.title.as_str()),
            ("m", "T")
        );

        let notes: UpdateMeetingNotesRequest = serde_json::from_value(
            json!({ "meetingId": "m", "notes": "x", "expectedNotesVersion": 2 }),
        )
        .expect("parse");
        assert_eq!(notes.expected_notes_version, 2);
        assert!(
            serde_json::from_value::<UpdateMeetingNotesRequest>(
                json!({ "meetingId": "m", "notes": "x", "version": 2 })
            )
            .is_err()
        );
    }

    #[test]
    fn level_dto_carries_one_level_per_track() {
        let both = serde_json::to_value(MeetingLevelDto::from(TrackLevels {
            microphone: 0.5,
            system: Some(0.25),
            is_system_audio_silent: false,
        }))
        .expect("serialize");
        assert_eq!(
            both,
            json!({ "microphone": 0.5, "system": 0.25, "isSystemAudioSilent": false })
        );
        let microphone_only = serde_json::to_value(MeetingLevelDto::from(TrackLevels {
            microphone: 0.0,
            system: None,
            is_system_audio_silent: false,
        }))
        .expect("serialize");
        assert_eq!(
            microphone_only,
            json!({ "microphone": 0.0, "system": null, "isSystemAudioSilent": false })
        );
        let silent_call = serde_json::to_value(MeetingLevelDto::from(TrackLevels {
            microphone: 0.3,
            system: Some(0.0),
            is_system_audio_silent: true,
        }))
        .expect("serialize");
        assert_eq!(silent_call["isSystemAudioSilent"], json!(true));
    }
}
