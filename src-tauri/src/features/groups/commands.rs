//! Tauri input adapter for groups.

use super::dto::{
    CreateGroupRequest, DeleteGroupRequest, GroupDto, RenameGroupRequest, ReorderGroupsRequest,
};
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

fn to_dtos(groups: Vec<super::domain::Group>) -> Vec<GroupDto> {
    groups.into_iter().map(GroupDto::from).collect()
}

#[tauri::command]
pub async fn list_groups(state: State<'_, AppState>) -> Result<Vec<GroupDto>, AppErrorDto> {
    let repository = state.group_repository();
    run_blocking(move || service::list_groups(&repository).map(to_dtos)).await
}

#[tauri::command]
pub async fn create_group(
    state: State<'_, AppState>,
    request: CreateGroupRequest,
) -> Result<GroupDto, AppErrorDto> {
    let repository = state.group_repository();
    run_blocking(move || service::create_group(&repository, &request.name).map(GroupDto::from))
        .await
}

#[tauri::command]
pub async fn rename_group(
    state: State<'_, AppState>,
    request: RenameGroupRequest,
) -> Result<GroupDto, AppErrorDto> {
    let repository = state.group_repository();
    run_blocking(move || {
        service::rename_group(&repository, &request.group_id, &request.name).map(GroupDto::from)
    })
    .await
}

#[tauri::command]
pub async fn delete_group(
    state: State<'_, AppState>,
    request: DeleteGroupRequest,
) -> Result<(), AppErrorDto> {
    let repository = state.group_repository();
    run_blocking(move || service::delete_group(&repository, &request.group_id)).await
}

#[tauri::command]
pub async fn reorder_groups(
    state: State<'_, AppState>,
    request: ReorderGroupsRequest,
) -> Result<Vec<GroupDto>, AppErrorDto> {
    let repository = state.group_repository();
    run_blocking(move || service::reorder_groups(&repository, &request.group_ids).map(to_dtos))
        .await
}
