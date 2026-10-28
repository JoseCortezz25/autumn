//! Tauri input adapter for the theme preference.

use super::dto::{SetThemeRequest, ThemeDto};
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

#[tauri::command]
pub async fn get_theme(state: State<'_, AppState>) -> Result<ThemeDto, AppErrorDto> {
    let store = state.theme_store();
    run_blocking(move || service::get_theme(&store).map(ThemeDto::from)).await
}

#[tauri::command]
pub async fn set_theme(
    state: State<'_, AppState>,
    request: SetThemeRequest,
) -> Result<ThemeDto, AppErrorDto> {
    let store = state.theme_store();
    run_blocking(move || service::set_theme(&store, &request.theme).map(ThemeDto::from)).await
}
