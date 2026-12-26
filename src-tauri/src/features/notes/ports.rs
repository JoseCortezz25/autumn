//! Persistence port for notes.

use super::domain::{
    Backlink, MarkdownContent, Note, NoteGraph, NoteIcon, NoteIconColor, NoteId, NotePlacement,
    NoteStats, NoteSummary, NoteTitle, NoteTitleEntry, SearchQuery, TimezoneOffset,
};
use crate::features::groups::domain::GroupId;
use crate::ipc::error::AppError;

/// Who writes the page marker of a new child page into its parent (contract §13).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PageMarkerPlacement {
    /// The repository appends the marker to the parent's content (when absent),
    /// in the same transaction as the insert.
    #[default]
    AppendToParent,
    /// The caller inserts the marker itself (the editor's `/page` command puts
    /// it at the caret and saves the parent): the parent is left unchanged.
    InsertedByCaller,
}

pub struct NewNote {
    pub title: NoteTitle,
    pub content: MarkdownContent,
    pub group_id: Option<GroupId>,
    /// Host note of the new ordinary page; `None` for a top-level note.
    pub parent_id: Option<NoteId>,
    /// Ignored for a top-level note.
    pub page_marker: PageMarkerPlacement,
    pub icon: Option<NoteIcon>,
    pub icon_color: Option<NoteIconColor>,
    pub now: i64,
}

/// Note-carrying variants are boxed: a note is far larger than the other variants.
pub enum CreateNoteOutcome {
    Created(Box<Note>),
    GroupNotFound,
    ParentNotFound,
}

pub enum MoveNoteToParentOutcome {
    Moved(Box<Note>),
    NoteNotFound,
    VersionMismatch,
    ParentNotFound,
    /// Database rows move through the database use cases, never through this one.
    IsDatabaseRow,
    IntoOwnDescendant,
}

pub enum UpdateNoteOutcome {
    Updated(Box<Note>),
    NotFound,
    VersionMismatch,
}

pub enum MoveNoteOutcome {
    Moved(Box<Note>),
    NoteNotFound,
    GroupNotFound,
}

pub enum ReorderNoteOutcome {
    Reordered(Box<Note>),
    NoteNotFound,
    AnchorNotFound,
    /// The note or the anchor is a child page or a database row.
    NotTopLevel,
}

/// Each mutating method runs in one transaction and checks its invariants atomically.
/// Writes that set content also rebuild the note's link index, and title changes
/// propagate to linking notes (contract §9.3–9.4), in the same transaction.
/// Tree changes keep the parents' page markers in sync (contract §13): `create`
/// with a parent, `move_to_parent` and `delete` rewrite the parent's content
/// (bumping its `version` and `updated_at`) only when it actually changes.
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
    /// Deletes the note (and, by cascade, its descendants); `now` stamps the
    /// parent whose page marker is removed.
    fn delete(&self, id: &NoteId, now: i64) -> Result<bool, AppError>;
    /// Every note's title, in resolution priority order (oldest first).
    fn list_titles(&self) -> Result<Vec<NoteTitleEntry>, AppError>;
    /// Note a link with this normalized key resolves to (contract §9.2).
    fn resolve_key(&self, key: &str) -> Result<Option<NoteId>, AppError>;
    /// Notes linking to `id`; `None` when the note does not exist.
    fn backlinks(&self, id: &NoteId) -> Result<Option<Vec<Backlink>>, AppError>;
    fn graph(&self) -> Result<NoteGraph, AppError>;
    /// Totals plus notes created per local day, read in one snapshot.
    fn stats(&self, offset: TimezoneOffset) -> Result<NoteStats, AppError>;
    fn move_to_group(
        &self,
        id: &NoteId,
        group_id: Option<&GroupId>,
        now: i64,
    ) -> Result<MoveNoteOutcome, AppError>;
    /// Reparents an ordinary page; bumps `version` (guarded by `expected_version`).
    fn move_to_parent(
        &self,
        id: &NoteId,
        expected_version: i64,
        parent_id: Option<&NoteId>,
        now: i64,
    ) -> Result<MoveNoteToParentOutcome, AppError>;
    /// Places a top-level note before/after another top-level note, adopting
    /// the anchor's group. Never bumps `version` or `updated_at`.
    fn reorder(
        &self,
        id: &NoteId,
        anchor_id: &NoteId,
        placement: NotePlacement,
    ) -> Result<ReorderNoteOutcome, AppError>;
    /// Pins the note at `now` unless it is already pinned (its first
    /// `pinned_at` is kept). Never bumps `version` or `updated_at`. `None`
    /// when the note does not exist.
    fn pin(&self, id: &NoteId, now: i64) -> Result<Option<Note>, AppError>;
    /// Clears the pin (a no-op when not pinned). Never bumps `version` or
    /// `updated_at`. `None` when the note does not exist.
    fn unpin(&self, id: &NoteId) -> Result<Option<Note>, AppError>;
    /// Updates the note's icon and tint color (`None` clears). Never bumps
    /// `version` or `updated_at`. `None` when the note does not exist.
    fn set_icon(
        &self,
        id: &NoteId,
        icon: Option<&NoteIcon>,
        icon_color: Option<NoteIconColor>,
    ) -> Result<Option<Note>, AppError>;
}
