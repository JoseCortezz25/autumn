//! Tauri input adapter for exports. The folder picker is opened here, from
//! Rust, so the webview never supplies a filesystem path.

use super::domain::check_pdf_size;
use super::dto::{
    BeginPdfExportRequest, ExportGroupRequest, ExportNoteRequest, ExportResultDto,
    FinishPdfExportRequest, PdfExportSessionDto,
};
use super::pdf_session;
use super::service::{self, ExportPlan, ExportScope};
use crate::app_state::AppState;
use crate::features::images::adapters::sqlite::SqliteImageStore;
use crate::ipc::error::{AppError, AppErrorDto};
use crate::ipc::{ensure_main_window, header_value, run_blocking};
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request};
use tauri::{State, Webview, Window};
use tauri_plugin_dialog::DialogExt;

const PICK_FOLDER_TITLE: &str = "Choose a folder for the exported notes";
/// Header carrying the PDF export session id (`write_pdf_export_file`).
pub const EXPORT_SESSION_HEADER: &str = "x-notacion-export-session";
/// Header carrying the id of the note the PDF belongs to.
pub const NOTE_ID_HEADER: &str = "x-notacion-note-id";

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

/// Starts a PDF export: validates the scope, asks for a folder, creates the
/// same folders as the `.md` export, and returns the notes for the webview to
/// render (`null` when the picker is dismissed).
#[tauri::command]
pub async fn begin_pdf_export(
    window: Window,
    state: State<'_, AppState>,
    request: BeginPdfExportRequest,
) -> Result<Option<PdfExportSessionDto>, AppErrorDto> {
    ensure_main_window(window.label())?;
    let scope = request.scope.into_scope()?;
    let notes = state.note_repository();
    let groups = state.group_repository();
    // Validate before asking for a folder, as the `.md` export does.
    let plan = run_blocking(move || {
        let plan = service::plan_export(&notes, &groups, &scope)?;
        pdf_session::check_plan_size(&plan)?;
        Ok(plan)
    })
    .await?;
    let sessions = state.pdf_export_sessions();
    run_blocking(move || {
        let Some(destination) = pick_destination(&window)? else {
            return Ok(None);
        };
        sessions
            .start(&plan, &destination)
            .map(|started| Some(PdfExportSessionDto::from(started)))
    })
    .await
}

/// Writes one note's PDF, sent as a raw binary body. The session and note
/// ids travel in headers; the file name comes from the stored note title.
#[tauri::command]
pub async fn write_pdf_export_file(
    webview: Webview,
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<(), AppErrorDto> {
    ensure_main_window(webview.label())?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::validation("The PDF must be sent as binary data.").into());
    };
    // Reject an oversized body before copying it.
    check_pdf_size(bytes.len())?;
    let session_id = header_value(&request, EXPORT_SESSION_HEADER)?
        .ok_or_else(|| AppError::validation("The export id is missing."))?;
    let note_id = header_value(&request, NOTE_ID_HEADER)?
        .ok_or_else(|| AppError::validation("The note id is missing."))?;
    let bytes = bytes.clone();
    let sessions = state.pdf_export_sessions();
    run_blocking(move || sessions.write(&session_id, &note_id, &bytes)).await
}

/// Ends a PDF export and returns the same summary as the `.md` export.
#[tauri::command]
pub async fn finish_pdf_export(
    window: Window,
    state: State<'_, AppState>,
    request: FinishPdfExportRequest,
) -> Result<ExportResultDto, AppErrorDto> {
    ensure_main_window(window.label())?;
    let sessions = state.pdf_export_sessions();
    run_blocking(move || {
        sessions
            .finish(&request.session_id)
            .map(ExportResultDto::from)
    })
    .await
}
