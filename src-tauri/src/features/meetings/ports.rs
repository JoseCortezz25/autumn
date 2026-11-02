//! Persistence port for meetings. Each mutating method runs in one transaction;
//! the meeting's note is created in that same transaction.

use super::domain::{Meeting, MeetingEvent, MeetingId, MeetingSegment, MeetingStatus};
use crate::features::notes::domain::{NoteId, NoteTitle};
use crate::ipc::error::AppError;

pub struct NewMeeting {
    pub id: MeetingId,
    pub title: NoteTitle,
    /// Id of the meeting's note, created together with the meeting.
    pub note_id: NoteId,
    pub now: i64,
}

pub struct MeetingDetail {
    pub meeting: Meeting,
    pub segments: Vec<MeetingSegment>,
}

/// Result of a conditional transition. `InvalidState` carries the status the
/// meeting really has, so the use case can explain why it was refused.
pub enum StatusChange {
    Changed(Meeting),
    NotFound,
    InvalidState(MeetingStatus),
}

pub trait MeetingRepository {
    fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError>;
    fn get_for_note(&self, note_id: &NoteId) -> Result<Option<MeetingDetail>, AppError>;
    fn create(&self, meeting: NewMeeting) -> Result<Meeting, AppError>;
    /// Applies one lifecycle event under a conditional update. `recording_file`
    /// is only used by `Start`. Bumps the version and `updated_at` on success.
    fn transition(
        &self,
        id: &MeetingId,
        event: MeetingEvent,
        now: i64,
        recording_file: Option<&str>,
    ) -> Result<StatusChange, AppError>;
    /// Ends every meeting still recording or paused (left over from a crash or a
    /// forced quit). Returns how many were ended.
    fn end_interrupted_recordings(&self, now: i64) -> Result<usize, AppError>;
}
