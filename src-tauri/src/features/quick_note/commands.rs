//! Tauri input adapter for the quick-note overlay. Both commands are granted
//! only to the `quick-note` window (`capabilities/quick-note.json`) and check
//! the calling window label again (defense in depth).

use super::QUICK_NOTE_WINDOW_LABEL;
use crate::app_state::MAIN_WINDOW_LABEL;
use crate::features::notes::NOTES_CHANGED_EVENT;
use crate::features::notes::dto::{NotesChangeSource, NotesChangedPayload};
use crate::ipc::error::{AppError, AppErrorDto};
use tauri::{AppHandle, Emitter, WebviewWindow};

fn ensure_quick_note_window(window: &WebviewWindow) -> Result<(), AppErrorDto> {
    if window.label() == QUICK_NOTE_WINDOW_LABEL {
        Ok(())
    } else {
        Err(AppErrorDto::from(AppError::permission_denied(
            "This window is not allowed to perform the operation.",
        )))
    }
}

/// Hides the overlay after Escape or a successful save. Never destroys it.
#[tauri::command]
pub async fn hide_quick_note(window: WebviewWindow) -> Result<(), AppErrorDto> {
    ensure_quick_note_window(&window)?;
    window.hide().map_err(|_| {
        AppErrorDto::from(AppError::internal(
            "The quick note window could not be hidden.",
        ))
    })
}

/// Tells the main window that the overlay created a note, so the main window
/// re-fetches notes exactly as it does for external changes. The overlay's
/// write runs on this process's connection, which `data_version` ignores.
#[tauri::command]
pub async fn notify_notes_changed(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<(), AppErrorDto> {
    ensure_quick_note_window(&window)?;
    app.emit_to(
        MAIN_WINDOW_LABEL,
        NOTES_CHANGED_EVENT,
        NotesChangedPayload {
            source: NotesChangeSource::QuickNote,
        },
    )
    .map_err(|_| AppErrorDto::from(AppError::internal("The main window could not be notified.")))
}
