//! Tauri input adapter for the meeting popup. `show_meeting_popup` is granted
//! to the main window only; `hide_meeting_popup` and `resize_meeting_popup`
//! only to the popup itself. All check the calling label again (defense in depth).

use super::{MAX_POPUP_TRACKS, MEETING_POPUP_WINDOW_LABEL, PopupMode};
use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
use crate::features::meetings::dto::MeetingIdRequest;
use crate::features::meetings::service;
use crate::ipc::error::{AppError, AppErrorDto};
use serde::Deserialize;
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

/// Popup layout on the wire: `compact` or `expanded`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PopupModeDto {
    Compact,
    Expanded,
}

impl From<PopupModeDto> for PopupMode {
    fn from(mode: PopupModeDto) -> Self {
        match mode {
            PopupModeDto::Compact => Self::Compact,
            PopupModeDto::Expanded => Self::Expanded,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResizeMeetingPopupRequest {
    pub mode: PopupModeDto,
    /// Track rows the expanded card shows: 1 (in person) or 2 (a call).
    pub track_count: u8,
}

/// Resizes the popup to its compact or expanded layout, keeping its position.
#[tauri::command]
pub async fn resize_meeting_popup(
    window: WebviewWindow,
    app: AppHandle,
    request: ResizeMeetingPopupRequest,
) -> Result<(), AppErrorDto> {
    ensure_label(&window, MEETING_POPUP_WINDOW_LABEL)?;
    if !(1..=MAX_POPUP_TRACKS).contains(&request.track_count) {
        return Err(AppErrorDto::from(AppError::validation(
            "A meeting has one or two audio tracks.",
        )));
    }
    super::resize_meeting_popup(&app, request.mode.into(), request.track_count).map_err(|_| {
        AppErrorDto::from(AppError::internal(
            "The meeting controls could not be resized.",
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn resize_request_reads_the_two_modes_only() {
        let request: ResizeMeetingPopupRequest =
            serde_json::from_value(json!({ "mode": "compact", "trackCount": 2 })).expect("parse");
        assert_eq!(PopupMode::from(request.mode), PopupMode::Compact);
        assert_eq!(request.track_count, 2);
        assert!(
            serde_json::from_value::<ResizeMeetingPopupRequest>(
                json!({ "mode": "huge", "trackCount": 1 })
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<ResizeMeetingPopupRequest>(
                json!({ "mode": "expanded", "trackCount": -1 })
            )
            .is_err()
        );
    }
}
