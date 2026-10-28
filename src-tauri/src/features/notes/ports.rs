//! Persistence port for notes.

use super::domain::{MarkdownContent, Note, NoteId, NoteSummary, NoteTitle, SearchQuery};
use crate::features::groups::domain::GroupId;
use crate::ipc::error::AppError;

pub struct NewNote {
    pub title: NoteTitle,
    pub content: MarkdownContent,
    pub group_id: Option<GroupId>,
    pub now: i64,
}

pub enum CreateNoteOutcome {
    Created(Note),
    GroupNotFound,
}

pub enum UpdateNoteOutcome {
    Updated(Note),
    NotFound,
    VersionMismatch,
}

pub enum MoveNoteOutcome {
    Moved(Note),
    NoteNotFound,
    GroupNotFound,
}

/// Each mutating method runs in one transaction and checks its invariants atomically.
pub trait NoteRepository {
    fn list(&self) -> Result<Vec<NoteSummary>, AppError>;
    fn search(&self, query: &SearchQuery, limit: usize) -> Result<Vec<NoteSummary>, AppError>;
    fn get(&self, id: &NoteId) -> Result<Option<Note>, AppError>;
    fn create(&self, note: NewNote) -> Result<CreateNoteOutcome, AppError>;
    fn update(
        &self,
        id: &NoteId,
        title: &NoteTitle,
        content: &MarkdownContent,
        expected_version: i64,
        now: i64,
    ) -> Result<UpdateNoteOutcome, AppError>;
    fn delete(&self, id: &NoteId) -> Result<bool, AppError>;
    fn move_to_group(
        &self,
        id: &NoteId,
        group_id: Option<&GroupId>,
        now: i64,
    ) -> Result<MoveNoteOutcome, AppError>;
}
