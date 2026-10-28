//! Group use cases, shared by UI commands and (future) MCP tools.

use super::domain::{Group, GroupId, GroupName, MAX_GROUPS};
use super::ports::{CreateGroupOutcome, GroupRepository, RenameGroupOutcome, ReorderGroupsOutcome};
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

fn name_taken_error() -> AppError {
    AppError::validation("A group with that name already exists.")
}

fn group_not_found() -> AppError {
    AppError::not_found("The group does not exist.")
}

pub fn list_groups(repository: &dyn GroupRepository) -> Result<Vec<Group>, AppError> {
    repository.list()
}

pub fn create_group(repository: &dyn GroupRepository, name: &str) -> Result<Group, AppError> {
    let name = GroupName::parse(name)?;
    match repository.create(&name, now_millis())? {
        CreateGroupOutcome::Created(group) => Ok(group),
        CreateGroupOutcome::NameTaken => Err(name_taken_error()),
        CreateGroupOutcome::LimitReached => Err(AppError::validation(format!(
            "No more than {MAX_GROUPS} groups can be created."
        ))),
    }
}

pub fn rename_group(
    repository: &dyn GroupRepository,
    group_id: &str,
    name: &str,
) -> Result<Group, AppError> {
    let id = GroupId::parse(group_id)?;
    let name = GroupName::parse(name)?;
    match repository.rename(&id, &name, now_millis())? {
        RenameGroupOutcome::Renamed(group) => Ok(group),
        RenameGroupOutcome::NotFound => Err(group_not_found()),
        RenameGroupOutcome::NameTaken => Err(name_taken_error()),
    }
}

pub fn delete_group(repository: &dyn GroupRepository, group_id: &str) -> Result<(), AppError> {
    let id = GroupId::parse(group_id)?;
    if repository.delete(&id)? {
        Ok(())
    } else {
        Err(group_not_found())
    }
}

pub fn reorder_groups(
    repository: &dyn GroupRepository,
    group_ids: &[String],
) -> Result<Vec<Group>, AppError> {
    if group_ids.len() > MAX_GROUPS {
        return Err(AppError::validation("Too many group ids."));
    }
    let ids = group_ids
        .iter()
        .map(|raw| GroupId::parse(raw))
        .collect::<Result<Vec<_>, _>>()?;
    match repository.reorder(&ids, now_millis())? {
        ReorderGroupsOutcome::Reordered(groups) => Ok(groups),
        ReorderGroupsOutcome::SetMismatch => Err(AppError::validation(
            "The new order must list every existing group exactly once.",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::sync::Arc;

    fn repository() -> SqliteGroupRepository {
        SqliteGroupRepository::new(Arc::new(Database::open_in_memory().expect("db")))
    }

    #[test]
    fn create_assigns_increasing_positions() {
        let repo = repository();
        let a = create_group(&repo, "Work").expect("a");
        let b = create_group(&repo, " Home ").expect("b");
        assert_eq!(a.position, 0);
        assert_eq!(b.position, 1);
        assert_eq!(b.name, "Home");
        let names: Vec<_> = list_groups(&repo)
            .expect("list")
            .into_iter()
            .map(|g| g.name)
            .collect();
        assert_eq!(names, vec!["Work", "Home"]);
    }

    #[test]
    fn names_are_unique_case_insensitively() {
        let repo = repository();
        create_group(&repo, "Work").expect("create");
        let error = create_group(&repo, "wORK").expect_err("duplicate");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }

    #[test]
    fn rename_allows_same_group_case_change_but_not_collisions() {
        let repo = repository();
        let work = create_group(&repo, "Work").expect("work");
        create_group(&repo, "Home").expect("home");
        let renamed = rename_group(&repo, work.id.as_str(), "WORK").expect("case change");
        assert_eq!(renamed.name, "WORK");
        let error = rename_group(&repo, work.id.as_str(), "home").expect_err("collision");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }

    #[test]
    fn rename_and_delete_unknown_group_return_not_found() {
        let repo = repository();
        let id = GroupId::generate();
        assert_eq!(
            rename_group(&repo, id.as_str(), "X")
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );
        assert_eq!(
            delete_group(&repo, id.as_str()).expect_err("missing").code,
            ErrorCode::NotFound
        );
        assert_eq!(
            delete_group(&repo, "bogus").expect_err("invalid").code,
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn reorder_requires_exact_permutation() {
        let repo = repository();
        let a = create_group(&repo, "A").expect("a");
        let b = create_group(&repo, "B").expect("b");
        let reordered =
            reorder_groups(&repo, &[b.id.as_str().to_owned(), a.id.as_str().to_owned()])
                .expect("reorder");
        assert_eq!(reordered[0].id, b.id);
        assert_eq!(reordered[1].id, a.id);

        let partial = reorder_groups(&repo, &[a.id.as_str().to_owned()]).expect_err("partial");
        assert_eq!(partial.code, ErrorCode::ValidationFailed);
        let duplicated =
            reorder_groups(&repo, &[a.id.as_str().to_owned(), a.id.as_str().to_owned()])
                .expect_err("duplicate");
        assert_eq!(duplicated.code, ErrorCode::ValidationFailed);
    }
}
