//! IPC contracts for meetings (camelCase JSON).

use super::domain::{Meeting, MeetingSegment};
use super::ports::MeetingDetail;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateMeetingRequest {
    pub title: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeetingIdRequest {
    pub meeting_id: String,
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
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// The meeting's note id, or `null` for a row whose note is gone.
    pub note_id: Option<String>,
    /// Recording file name only (never a path), or `null` before the first recording.
    pub recording_file: Option<String>,
    /// Milliseconds recorded before the running segment (excludes paused time).
    pub active_ms: i64,
    /// Start of the running segment, or `null` while draft, paused or ended.
    pub running_since: Option<i64>,
    pub is_muted: bool,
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
            started_at: meeting.started_at,
            ended_at: meeting.ended_at,
            note_id: meeting.note_id.map(|id| id.as_str().to_owned()),
            recording_file: meeting.recording_file,
            active_ms: meeting.active_ms,
            running_since: meeting.running_since,
            is_muted: meeting.is_muted,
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
    pub text: String,
}

impl From<MeetingSegment> for MeetingSegmentDto {
    fn from(segment: MeetingSegment) -> Self {
        Self {
            position: segment.position,
            start_ms: segment.start_ms,
            end_ms: segment.end_ms,
            speaker: segment.speaker,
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

/// Voice-meter level: the loudest microphone peak since the last read, 0..=1.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingLevelDto {
    pub level: f32,
}
