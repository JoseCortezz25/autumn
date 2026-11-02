//! Meeting domain: identity, title limit, lifecycle status, and transcript segments.

use crate::features::notes::domain::NoteId;
use crate::features::text_rules;
use crate::ipc::error::AppError;

pub const MAX_MEETING_TITLE_CHARS: usize = 200;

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

/// Meeting title: trimmed, 1 to 200 characters, no control characters. The
/// same rules as a note title, because the meeting's note carries this title.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MeetingTitle(String);

impl MeetingTitle {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        let length = trimmed.chars().count();
        if length == 0 {
            return Err(AppError::validation("The meeting title cannot be empty."));
        }
        if length > MAX_MEETING_TITLE_CHARS {
            return Err(AppError::validation(format!(
                "The meeting title cannot exceed {MAX_MEETING_TITLE_CHARS} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(
                "The meeting title cannot contain control characters.",
            ));
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Lifecycle status. Only `Draft` is written by this version; the capture slice
/// adds the transitions to `Recording` and `Ended`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeetingStatus {
    Draft,
    Recording,
    Ended,
}

impl MeetingStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Recording => "recording",
            Self::Ended => "ended",
        }
    }

    pub fn from_stored(raw: &str) -> Result<Self, AppError> {
        match raw {
            "draft" => Ok(Self::Draft),
            "recording" => Ok(Self::Recording),
            "ended" => Ok(Self::Ended),
            _ => Err(AppError::internal("A stored meeting status is not valid.")),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Meeting {
    pub id: MeetingId,
    pub title: String,
    pub status: MeetingStatus,
    pub started_at: Option<i64>,
    pub ended_at: Option<i64>,
    /// The manual-notes note. `None` once that note was deleted on its own.
    pub note_id: Option<NoteId>,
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
