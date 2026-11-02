//! Tauri input adapter for the meeting popup. `show_meeting_popup` is granted
//! to the main window only; `hide_meeting_popup` only to the popup itself. Both
//! check the calling label again (defense in depth).

use super::MEETING_POPUP_WINDOW_LABEL;
use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
use crate::features::meetings::dto::MeetingIdRequest;
use crate::features::meetings::service;
use crate::ipc::error::{AppError, AppErrorDto};
use tauri::{AppHandle, State, WebviewWindow};

fn ensure_label(window: &WebviewWindow, expected: &str) -> Result<(), AppErrorDto> {
    if window.label() == expected {
        Ok(())
    } else {
        Err(AppErrorDto::from(AppError::permission_denied(
            "This window is not allowed to perform the operation.",
        )))
    }
}

/// Shows the popup for an existing meeting. The meeting must exist, so an
/// unknown id never reaches the window URL. Async because it creates a window
/// (sync commands can deadlock on Windows when they do that).
#[tauri::command]
pub async fn show_meeting_popup(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    request: MeetingIdRequest,
) -> Result<(), AppErrorDto> {
    ensure_label(&window, MAIN_WINDOW_LABEL)?;
    let repository = state.meeting_repository();
    service::get_meeting(&repository, &request.meeting_id).map_err(AppErrorDto::from)?;
    super::show_meeting_popup(&app, &request.meeting_id).map_err(|_| {
        AppErrorDto::from(AppError::internal(
            "The meeting controls could not be shown.",
        ))
    })
}

/// Hides the popup after the close affordance or Escape. The recording continues.
#[tauri::command]
pub fn hide_meeting_popup(window: WebviewWindow, app: AppHandle) -> Result<(), AppErrorDto> {
    ensure_label(&window, MEETING_POPUP_WINDOW_LABEL)?;
    super::hide_meeting_popup(&app).map_err(|_| {
        AppErrorDto::from(AppError::internal(
            "The meeting controls could not be hidden.",
        ))
    })
}
