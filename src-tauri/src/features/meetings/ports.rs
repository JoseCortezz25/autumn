//! Persistence port for meetings. Each mutating method runs in one transaction;
//! the meeting's note is created, renamed or deleted in that same transaction.

use super::domain::{Meeting, MeetingId, MeetingSegment, MeetingTitle};
use crate::features::notes::domain::NoteId;
use crate::ipc::error::AppError;

pub struct NewMeeting {
    pub id: MeetingId,
    pub title: MeetingTitle,
    /// Id of the manual-notes note created together with the meeting.
    pub note_id: NoteId,
    pub now: i64,
}

pub struct MeetingDetail {
    pub meeting: Meeting,
    pub segments: Vec<MeetingSegment>,
}

pub enum RenameMeetingOutcome {
    Renamed(Meeting),
    NotFound,
    VersionMismatch,
}

pub trait MeetingRepository {
    /// Newest first.
    fn list(&self) -> Result<Vec<Meeting>, AppError>;
    fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError>;
    fn create(&self, meeting: NewMeeting) -> Result<Meeting, AppError>;
    fn rename(
        &self,
        id: &MeetingId,
        expected_version: i64,
        title: &MeetingTitle,
        now: i64,
    ) -> Result<RenameMeetingOutcome, AppError>;
    /// Deletes the meeting, its segments and its note. `false` when it did not exist.
    fn delete(&self, id: &MeetingId) -> Result<bool, AppError>;
}
