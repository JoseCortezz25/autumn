//! Tauri input adapter for images.

use super::dto::ImageDto;
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::{AppError, AppErrorDto};
use crate::ipc::{ensure_main_window, header_value, run_blocking};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{State, Webview};

/// Header carrying the image MIME type (required).
pub const MIME_HEADER: &str = "x-notacion-image-mime";
/// Header carrying the owning note id (optional).
pub const NOTE_ID_HEADER: &str = "x-notacion-note-id";

/// Stores an image sent as a raw binary body. Returns its id for
/// `notacion-image://<id>` references.
#[tauri::command]
pub async fn add_image(
    state: State<'_, AppState>,
    webview: Webview,
    request: Request<'_>,
) -> Result<ImageDto, AppErrorDto> {
    ensure_main_window(webview.label())?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::validation("The image must be sent as binary data.").into());
    };
    let bytes = bytes.clone();
    let mime = header_value(&request, MIME_HEADER)?
        .ok_or_else(|| AppError::validation("The image type is missing."))?;
    let note_id = header_value(&request, NOTE_ID_HEADER)?;
    let store = state.image_store();
    run_blocking(move || {
        service::add_image(&store, note_id.as_deref(), &mime, bytes).map(ImageDto::from)
    })
    .await
}

/// Returns the stored bytes of an image (e.g. to copy it to the clipboard),
/// as a raw binary response. Only ids of images stored in SQLite resolve.
#[tauri::command]
pub async fn read_image(
    state: State<'_, AppState>,
    webview: Webview,
    image_id: String,
) -> Result<Response, AppErrorDto> {
    ensure_main_window(webview.label())?;
    let store = state.image_store();
    run_blocking(move || {
        service::get_image(&store, &image_id).map(|image| Response::new(image.bytes))
    })
    .await
}
