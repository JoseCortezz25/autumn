//! Tauri input adapter for the AI / MCP setup screen. No arguments: Shape and
//! Limits are trivially satisfied; Authority is the main window (capability
//! ACL plus this check); the manifest invariants are checked in `manifest.rs`.

use super::dto::McpSetupDto;
use super::service::{self, Platform, SetupEnvironment};
use super::sidecar::probe_file;
use crate::ipc::error::{AppError, AppErrorDto};
use crate::ipc::{ensure_main_window, run_blocking};
use crate::persistence::DATABASE_FILE_NAME;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Window};

/// Triple the app was compiled for (exported by `tauri-build`).
const TARGET_TRIPLE: &str = env!("TAURI_ENV_TARGET_TRIPLE");

/// `src-tauri/binaries` of the checkout, only for debug builds.
fn dev_binaries_dir() -> Option<PathBuf> {
    cfg!(debug_assertions).then(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries"))
}

#[tauri::command]
pub async fn get_mcp_setup(app: AppHandle, window: Window) -> Result<McpSetupDto, AppErrorDto> {
    ensure_main_window(window.label())?;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| AppError::internal("The app data folder could not be resolved."))?;
    let executable_dir = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|path| path.parent().map(Path::to_path_buf));
    let environment = SetupEnvironment {
        executable_dir,
        dev_binaries_dir: dev_binaries_dir(),
        target_triple: TARGET_TRIPLE.to_owned(),
        database_path: data_dir.join(DATABASE_FILE_NAME),
        platform: Platform::current(),
    };
    run_blocking(move || service::get_mcp_setup(&environment, probe_file).map(McpSetupDto::from))
        .await
}
