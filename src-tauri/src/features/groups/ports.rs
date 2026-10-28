//! Persistence port for groups.

use super::domain::{Group, GroupId, GroupName};
use crate::ipc::error::AppError;

pub enum CreateGroupOutcome {
    Created(Group),
    NameTaken,
    LimitReached,
}

pub enum RenameGroupOutcome {
    Renamed(Group),
    NotFound,
    NameTaken,
}

pub enum ReorderGroupsOutcome {
    Reordered(Vec<Group>),
    /// The provided ids are not exactly the set of existing groups.
    SetMismatch,
}

/// Each mutating method runs in one transaction and checks its invariants atomically.
pub trait GroupRepository {
    fn list(&self) -> Result<Vec<Group>, AppError>;
    fn create(&self, name: &GroupName, now: i64) -> Result<CreateGroupOutcome, AppError>;
    fn rename(
        &self,
        id: &GroupId,
        name: &GroupName,
        now: i64,
    ) -> Result<RenameGroupOutcome, AppError>;
    /// Deletes the group; its notes become ungrouped (`ON DELETE SET NULL`).
    fn delete(&self, id: &GroupId) -> Result<bool, AppError>;
    fn reorder(&self, ordered_ids: &[GroupId], now: i64) -> Result<ReorderGroupsOutcome, AppError>;
}
