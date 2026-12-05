//! Tauri input adapter for call detection. The setting commands are granted to
//! the main window only; "Record" and "Not now" to the prompt window only. All
//! of them check the calling label again (defense in depth).

use super::dto::{
    AcceptCallPromptRequest, CallDetectionSettingDto, CallMeetingDto, SetCallDetectionRequest,
};
use super::monitor::CallDetectionMonitor;
use super::prompt_window::{self, CALL_PROMPT_WINDOW_LABEL};
use super::{CALL_MEETING_CREATED_EVENT, service};
use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
use crate::features::meetings::adapters::audio_capture;
use crate::features::meetings::commands as meeting_commands;
use crate::ipc::error::{AppError, AppErrorDto};
use crate::ipc::run_blocking;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State, WebviewWindow};

fn ensure_label(window: &WebviewWindow, expected: &str) -> Result<(), AppErrorDto> {
    if window.label() == expected {
        Ok(())
    } else {
        Err(AppErrorDto::from(AppError::permission_denied(
            "This window is not allowed to perform the operation.",
        )))
    }
}

#[tauri::command]
pub async fn get_call_detection(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<CallDetectionSettingDto, AppErrorDto> {
    ensure_label(&window, MAIN_WINDOW_LABEL)?;
    let store = state.preference_store();
    run_blocking(move || {
        service::is_call_detection_enabled(&store)
            .map(|is_enabled| CallDetectionSettingDto { is_enabled })
    })
    .await
}

/// Persists the preference, then starts or stops detection right away.
#[tauri::command]
pub async fn set_call_detection(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    monitor: State<'_, Arc<CallDetectionMonitor>>,
    request: SetCallDetectionRequest,
) -> Result<CallDetectionSettingDto, AppErrorDto> {
    ensure_label(&window, MAIN_WINDOW_LABEL)?;
    let store = state.preference_store();
    let is_enabled =
        run_blocking(move || service::set_call_detection_enabled(&store, request.is_enabled))
            .await?;
    if monitor.set_enabled(is_enabled) {
        prompt_window::hide_call_prompt_logged(&app);
    }
    Ok(CallDetectionSettingDto { is_enabled })
}

/// "Not now": hides the prompt; its app is not offered again until it stops
/// using the microphone.
#[tauri::command]
pub async fn dismiss_call_prompt(
    window: WebviewWindow,
    app: AppHandle,
    monitor: State<'_, Arc<CallDetectionMonitor>>,
) -> Result<(), AppErrorDto> {
    ensure_label(&window, CALL_PROMPT_WINDOW_LABEL)?;
    monitor.dismiss();
    prompt_window::hide_call_prompt(&app)
        .map_err(|_| AppErrorDto::from(AppError::internal("The call prompt could not be hidden.")))
}

/// "Record": creates a note titled `title` holding one meeting block, records
/// that meeting as a call and asks the main window to open the note. The
/// floating controls follow the usual rule (shown while the main window is not
/// focused).
/// Only valid while the prompt is open (the app it offered comes from Rust,
/// never from the page).
#[tauri::command]
pub async fn accept_call_prompt(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    monitor: State<'_, Arc<CallDetectionMonitor>>,
    request: AcceptCallPromptRequest,
) -> Result<CallMeetingDto, AppErrorDto> {
    ensure_label(&window, CALL_PROMPT_WINDOW_LABEL)?;
    if monitor.accept().is_none() {
        return Err(AppErrorDto::from(AppError::validation(
            "There is no detected call to record.",
        )));
    }
    prompt_window::hide_call_prompt_logged(&app);

    let repository = state.meeting_repository();
    let recorder = state.meeting_recorder();
    let recorded = run_blocking(move || {
        service::record_detected_call(
            &repository,
            &recorder,
            &request.title,
            audio_capture::open_meeting_captures,
        )
    })
    .await?;

    let error_message = recorded.recording_error.map(|error| error.message);
    let call_meeting = CallMeetingDto::new(&recorded.meeting, error_message);
    announce(&app, &call_meeting);
    Ok(call_meeting)
}

/// Tells the main window to open the new meeting note, tells both windows to
/// re-read meetings and re-applies the popup visibility rule.
fn announce(app: &AppHandle, call_meeting: &CallMeetingDto) {
    if let Err(error) = app.emit_to(
        MAIN_WINDOW_LABEL,
        CALL_MEETING_CREATED_EVENT,
        call_meeting.clone(),
    ) {
        eprintln!("[notacion] failed to emit {CALL_MEETING_CREATED_EVENT}: {error}");
    }
    meeting_commands::announce_change(app, &call_meeting.meeting_id);
}
