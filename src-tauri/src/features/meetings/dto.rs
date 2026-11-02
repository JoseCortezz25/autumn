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
pub struct UpdateMeetingTitleRequest {
    pub meeting_id: String,
    pub expected_version: i64,
    pub title: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingDto {
    pub id: String,
    pub title: String,
    pub status: &'static str,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// Manual-notes note id, or `null` once that note was deleted on its own.
    pub note_id: Option<String>,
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
