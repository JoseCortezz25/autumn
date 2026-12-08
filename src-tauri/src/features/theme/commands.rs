//! Tauri input adapter for the theme and editor-mode preferences.

use super::backdrop;
use super::dto::{
    EditorModeDto, SetEditorModeRequest, SetThemeRequest, SetTransparencyRequest, ThemeDto,
    TransparencyDto,
};
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

#[tauri::command]
pub async fn get_theme(state: State<'_, AppState>) -> Result<ThemeDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || service::get_theme(&store).map(ThemeDto::from)).await
}

#[tauri::command]
pub async fn set_theme(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    request: SetThemeRequest,
) -> Result<ThemeDto, AppErrorDto> {
    let store = state.preference_store();
    let dto = run_blocking(move || service::set_theme(&store, &request.theme).map(ThemeDto::from))
        .await?;
    backdrop::sync(&app);
    Ok(dto)
}

#[tauri::command]
pub async fn get_editor_mode(state: State<'_, AppState>) -> Result<EditorModeDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || service::get_editor_mode(&store).map(EditorModeDto::from)).await
}

#[tauri::command]
pub async fn set_editor_mode(
    state: State<'_, AppState>,
    request: SetEditorModeRequest,
) -> Result<EditorModeDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || {
        service::set_editor_mode(&store, &request.editor_mode).map(EditorModeDto::from)
    })
    .await
}

#[tauri::command]
pub async fn get_vim_mode(
    state: State<'_, AppState>,
) -> Result<super::dto::VimModeDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || {
        service::get_vim_mode(&store).map(|enabled| super::dto::VimModeDto { enabled })
    })
    .await
}

#[tauri::command]
pub async fn set_vim_mode(
    state: State<'_, AppState>,
    request: super::dto::SetVimModeRequest,
) -> Result<super::dto::VimModeDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || {
        service::set_vim_mode(&store, request.enabled)
            .map(|enabled| super::dto::VimModeDto { enabled })
    })
    .await
}

#[tauri::command]
pub async fn get_transparency(state: State<'_, AppState>) -> Result<TransparencyDto, AppErrorDto> {
    let store = state.preference_store();
    run_blocking(move || service::get_transparency(&store).map(TransparencyDto::from)).await
}

#[tauri::command]
pub async fn set_transparency(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    request: SetTransparencyRequest,
) -> Result<TransparencyDto, AppErrorDto> {
    let store = state.preference_store();
    let dto = run_blocking(move || {
        service::set_transparency(&store, request.enabled, &request.intensity)
            .map(TransparencyDto::from)
    })
    .await?;
    backdrop::sync(&app);
    Ok(dto)
}
