//! Call detection: while the app runs, notices when another app (Teams, Zoom,
//! a browser on Google Meet, FaceTime, Slack…) starts using the microphone and
//! offers to record the call. "Record" reuses the meeting use cases: it creates
//! a meeting note, records it as a call and shows the floating controls.
//!
//! Layout: `ports` (the OS view of microphone use) with a Core Audio adapter on
//! macOS and a no-op elsewhere; `domain` (which apps count, their names);
//! `prompt_rules` (pure debounce / re-prompt state machine); `monitor` (the
//! polling thread); `prompt_window` (the prompt window); `service` (the
//! preference and the record use case).

pub mod adapters;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod monitor;
pub mod ports;
pub mod prompt_rules;
pub mod prompt_window;
pub mod service;

use crate::app_state::AppState;
use monitor::CallDetectionMonitor;
use std::sync::Arc;
use tauri::{AppHandle, Manager};

/// Event sent to the main window after "Record": open the meeting note.
pub const CALL_MEETING_CREATED_EVENT: &str = "call-meeting-created";

/// Registers the shared monitor state and starts polling. Runs after
/// `app_state::initialize`; detection starts on unless the user turned it off.
pub fn start(app: &AppHandle) {
    let is_enabled = app
        .try_state::<AppState>()
        .map(|state| service::is_call_detection_enabled(&state.preference_store()))
        .unwrap_or(Ok(true))
        .unwrap_or(true);
    let monitor = Arc::new(CallDetectionMonitor::new(is_enabled));
    app.manage(monitor.clone());
    monitor::spawn_monitor(app.clone(), monitor);
}
