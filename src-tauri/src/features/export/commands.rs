//! Tauri input adapter for exports. The folder picker is opened here, from
//! Rust, so the webview never supplies a filesystem path.

use super::dto::{ExportGroupRequest, ExportNoteRequest, ExportResultDto};
use super::service::{self, ExportPlan, ExportScope};
use crate::app_state::AppState;
use crate::features::images::adapters::sqlite::SqliteImageStore;
use crate::ipc::error::{AppError, AppErrorDto};
use crate::ipc::{ensure_main_window, run_blocking};
use std::path::PathBuf;
use tauri::{State, Window};
use tauri_plugin_dialog::DialogExt;

const PICK_FOLDER_TITLE: &str = "Choose a folder for the exported notes";

/// Blocking folder picker (runs on the blocking pool, never the main thread).
fn pick_destination(window: &Window) -> Result<Option<PathBuf>, AppError> {
    let picked = window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(PICK_FOLDER_TITLE)
        .set_can_create_directories(true)
        .blocking_pick_folder();
    match picked {
        None => Ok(None),
        Some(path) => path
            .into_path()
            .map(Some)
            .map_err(|_| AppError::validation("The selected export folder is not available.")),
    }
}

async fn plan_and_write(
    window: Window,
    state: State<'_, AppState>,
    scope: Result<ExportScope, AppError>,
) -> Result<ExportResultDto, AppErrorDto> {
    ensure_main_window(window.label())?;
    let scope = scope?;
    let notes = state.note_repository();
    let groups = state.group_repository();
    // Validate and snapshot before asking for a folder, so a missing note
    // fails immediately instead of after the picker.
    let plan = run_blocking(move || service::plan_export(&notes, &groups, &scope)).await?;
    let images = state.image_store();
    run_blocking(move || write_with_picker(&window, &plan, &images)).await
}

fn write_with_picker(
    window: &Window,
    plan: &ExportPlan,
    images: &SqliteImageStore,
) -> Result<ExportResultDto, AppError> {
    let Some(destination) = pick_destination(window)? else {
        return Ok(ExportResultDto::cancelled());
    };
    service::write_export(plan, images, &destination).map(ExportResultDto::from)
}

#[tauri::command]
pub async fn export_note(
    window: Window,
    state: State<'_, AppState>,
    request: ExportNoteRequest,
) -> Result<ExportResultDto, AppErrorDto> {
    plan_and_write(window, state, ExportScope::note(&request.note_id)).await
}

#[tauri::command]
pub async fn export_group(
    window: Window,
    state: State<'_, AppState>,
    request: ExportGroupRequest,
) -> Result<ExportResultDto, AppErrorDto> {
    plan_and_write(window, state, ExportScope::group(&request.group_id)).await
}

#[tauri::command]
pub async fn export_all_notes(
    window: Window,
    state: State<'_, AppState>,
) -> Result<ExportResultDto, AppErrorDto> {
    plan_and_write(window, state, Ok(ExportScope::AllNotes)).await
}
