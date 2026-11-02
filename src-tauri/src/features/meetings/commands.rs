//! Tauri input adapter for meetings.

use super::dto::{
    CreateMeetingRequest, MeetingDetailDto, MeetingDto, MeetingIdRequest, UpdateMeetingTitleRequest,
};
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

#[tauri::command]
pub async fn create_meeting(
    state: State<'_, AppState>,
    request: CreateMeetingRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || service::create_meeting(&repository, &request.title).map(MeetingDto::from))
        .await
}

#[tauri::command]
pub async fn list_meetings(state: State<'_, AppState>) -> Result<Vec<MeetingDto>, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::list_meetings(&repository)
            .map(|meetings| meetings.into_iter().map(MeetingDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn get_meeting(
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<MeetingDetailDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::get_meeting(&repository, &request.meeting_id).map(MeetingDetailDto::from)
    })
    .await
}

#[tauri::command]
pub async fn update_meeting_title(
    state: State<'_, AppState>,
    request: UpdateMeetingTitleRequest,
) -> Result<MeetingDto, AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || {
        service::update_meeting_title(
            &repository,
            &request.meeting_id,
            request.expected_version,
            &request.title,
        )
        .map(MeetingDto::from)
    })
    .await
}

#[tauri::command]
pub async fn delete_meeting(
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<(), AppErrorDto> {
    let repository = state.meeting_repository();
    run_blocking(move || service::delete_meeting(&repository, &request.meeting_id)).await
}
