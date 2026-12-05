//! Ports for meetings: persistence (each mutating method runs in one
//! transaction) and the operating system's Trash.

use super::domain::{
    Meeting, MeetingEvent, MeetingId, MeetingKind, MeetingNotes, MeetingSegment, MeetingStatus,
};
use crate::features::notes::domain::{NoteId, NoteTitle};
use crate::ipc::error::AppError;
use std::path::Path;

/// The operating system's Trash (Recycle Bin on Windows), where the user can
/// get a file back. The startup sweep moves orphan recordings there instead of
/// deleting them.
pub trait RecordingTrash {
    /// Moves one file to the Trash. On failure the file stays where it is.
    fn move_to_trash(&self, path: &Path) -> Result<(), TrashError>;
}

/// Why a move to the Trash failed: a short code for logs, never a path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashError {
    code: String,
}

impl TrashError {
    pub fn new(code: impl Into<String>) -> Self {
        Self { code: code.into() }
    }

    pub fn code(&self) -> &str {
        &self.code
    }
}

pub struct NewMeeting {
    pub id: MeetingId,
    pub title: NoteTitle,
    /// The host note: an existing note for `create`, a new one for
    /// `create_with_host_note`.
    pub note_id: NoteId,
    pub kind: MeetingKind,
    pub now: i64,
}

pub struct MeetingDetail {
    pub meeting: Meeting,
    pub segments: Vec<MeetingSegment>,
}

/// What a `Start` stores: the meeting kind and the WAV files the recording
/// writes (file names only, never paths).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordingFiles {
    pub kind: MeetingKind,
    pub microphone: String,
    /// `None` for an in-person meeting, or when system audio could not be
    /// captured: the meeting then records the microphone only.
    pub system: Option<String>,
}

/// Result of a conditional transition. `InvalidState` carries the status the
/// meeting really has, so the use case can explain why it was refused.
/// Returned once per command and never stored, so the large variant is not boxed.
#[allow(clippy::large_enum_variant)]
pub enum StatusChange {
    Changed(Meeting),
    NotFound,
    InvalidState(MeetingStatus),
}

#[allow(clippy::large_enum_variant)]
pub enum CreateMeetingOutcome {
    Created(Meeting),
    NoteNotFound,
}

#[allow(clippy::large_enum_variant)]
pub enum UpdateMeetingNotesOutcome {
    Updated(Meeting),
    NotFound,
    /// The stored `notes_version` is not the expected one.
    Conflict,
}

pub enum DeleteMeetingOutcome {
    /// The row is gone; these are the recording file names it stored (file
    /// names only), for the caller to remove from the recordings folder.
    Deleted {
        recording_files: Vec<String>,
    },
    NotFound,
    /// The meeting is recording or paused: nothing was deleted.
    Live,
}

pub trait MeetingRepository {
    fn get(&self, id: &MeetingId) -> Result<Option<MeetingDetail>, AppError>;
    /// The meetings hosted by `note_id` in creation order (`created_at`, then
    /// insertion order for the same millisecond); `None` when the note
    /// does not exist.
    fn list_for_note(&self, note_id: &NoteId) -> Result<Option<Vec<Meeting>>, AppError>;
    /// Creates a draft meeting hosted by an existing note. The host's content
    /// is not touched: the caller inserts the marker.
    fn create(&self, meeting: NewMeeting) -> Result<CreateMeetingOutcome, AppError>;
    /// Creates a new top-level note titled like the meeting whose content is
    /// the meeting's marker, and the draft meeting it hosts, in one transaction.
    fn create_with_host_note(&self, meeting: NewMeeting) -> Result<Meeting, AppError>;
    fn rename(
        &self,
        id: &MeetingId,
        title: &NoteTitle,
        now: i64,
    ) -> Result<Option<Meeting>, AppError>;
    fn update_notes(
        &self,
        id: &MeetingId,
        notes: &MeetingNotes,
        expected_notes_version: i64,
        now: i64,
    ) -> Result<UpdateMeetingNotesOutcome, AppError>;
    /// Deletes a meeting that is not recording or paused, with its segments
    /// and transcription job.
    fn delete(&self, id: &MeetingId) -> Result<DeleteMeetingOutcome, AppError>;
    /// Ids among `ids` that are still stored.
    fn existing_ids(&self, ids: &[MeetingId]) -> Result<Vec<MeetingId>, AppError>;
    /// Ids of the meetings hosted by `note_id` or by any of its descendant
    /// notes (the notes a delete of `note_id` removes).
    fn ids_in_note_tree(&self, note_id: &NoteId) -> Result<Vec<MeetingId>, AppError>;
    /// Applies one lifecycle event under a conditional update. `files` is only
    /// used (and required) by `Start`. Bumps the version and `updated_at` on success.
    fn transition(
        &self,
        id: &MeetingId,
        event: MeetingEvent,
        now: i64,
        files: Option<&RecordingFiles>,
    ) -> Result<StatusChange, AppError>;
    /// Ends every meeting still recording or paused (left over from a crash or a
    /// forced quit). Returns how many were ended.
    fn end_interrupted_recordings(&self, now: i64) -> Result<usize, AppError>;
}
