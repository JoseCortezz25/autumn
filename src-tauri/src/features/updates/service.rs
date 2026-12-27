//! Application update checks and verified installation via `tauri-plugin-updater`.

use super::dto::{
    UPDATE_PROGRESS_EVENT, UpdateCheckResultDto, UpdateDownloadProgressDto, UpdaterInfoDto,
};
use crate::app_state::MAIN_WINDOW_LABEL;
use crate::ipc::error::AppError;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_updater::UpdaterExt;

const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const UPDATE_INSTALL_TIMEOUT: Duration = Duration::from_secs(600);

static INSTALL_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct InstallGuard;

impl InstallGuard {
    fn acquire() -> Result<Self, AppError> {
        INSTALL_IN_PROGRESS
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| Self)
            .map_err(|_| AppError::conflict("An update installation is already in progress."))
    }
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALL_IN_PROGRESS.store(false, Ordering::Release);
    }
}

/// Returns true when the bundled `plugins.updater.pubkey` contains a non-empty signing key.
pub fn has_configured_pubkey(plugin_config: Option<&serde_json::Value>) -> bool {
    plugin_config
        .and_then(|value| value.get("pubkey"))
        .and_then(serde_json::Value::as_str)
        .is_some_and(|key| !key.trim().is_empty())
}

pub fn is_updater_configured<R: Runtime>(app: &AppHandle<R>) -> bool {
    has_configured_pubkey(app.config().plugins.0.get("updater"))
}

pub fn get_updater_info<R: Runtime>(app: &AppHandle<R>) -> UpdaterInfoDto {
    UpdaterInfoDto {
        current_version: app.package_info().version.to_string(),
        is_configured: is_updater_configured(app),
    }
}

pub async fn check_for_update<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<UpdateCheckResultDto, AppError> {
    let current_version = app.package_info().version.to_string();
    if !is_updater_configured(app) {
        return Ok(UpdateCheckResultDto::NotConfigured { current_version });
    }

    let updater = app
        .updater_builder()
        .timeout(UPDATE_CHECK_TIMEOUT)
        .build()
        .map_err(|error| {
            eprintln!("[autumn] updater setup failed: {error}");
            AppError::internal("Could not initialize the updater.")
        })?;

    let update = updater.check().await.map_err(|error| {
        eprintln!("[autumn] update check failed: {error}");
        AppError::internal("Could not check for updates. Check your connection and try again.")
    })?;

    match update {
        Some(update) => Ok(UpdateCheckResultDto::Available {
            current_version: update.current_version,
            version: update.version,
            published_at: update.date.map(|date| date.to_string()),
            notes: update.body.filter(|body| !body.trim().is_empty()),
        }),
        None => Ok(UpdateCheckResultDto::UpToDate { current_version }),
    }
}

pub async fn install_update(app: &AppHandle) -> Result<(), AppError> {
    let _guard = InstallGuard::acquire()?;

    if !is_updater_configured(app) {
        return Err(AppError::validation(
            "Automatic updates are not configured in this build.",
        ));
    }

    let updater = app
        .updater_builder()
        .timeout(UPDATE_INSTALL_TIMEOUT)
        .build()
        .map_err(|error| {
            eprintln!("[autumn] updater setup failed: {error}");
            AppError::internal("Could not initialize the updater.")
        })?;

    let update = updater
        .check()
        .await
        .map_err(|error| {
            eprintln!("[autumn] update check before install failed: {error}");
            AppError::internal("Could not check for updates. Check your connection and try again.")
        })?
        .ok_or_else(|| AppError::not_found("Autumn is already up to date."))?;

    let mut downloaded_bytes: u64 = 0;
    let progress_app = app.clone();
    update
        .download_and_install(
            move |chunk_length, total_bytes| {
                downloaded_bytes = downloaded_bytes.saturating_add(chunk_length as u64);
                let payload = UpdateDownloadProgressDto::from_bytes(downloaded_bytes, total_bytes);
                let _ = progress_app.emit_to(MAIN_WINDOW_LABEL, UPDATE_PROGRESS_EVENT, payload);
            },
            || {},
        )
        .await
        .map_err(|error| {
            eprintln!("[autumn] update download/install failed: {error}");
            AppError::internal("Could not download or verify the update.")
        })?;

    // Finalize any active meeting recording before restarting the process.
    crate::finalize_meeting_recording(app);
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_configured_pubkey_only_when_non_empty() {
        assert!(!has_configured_pubkey(None));
        assert!(!has_configured_pubkey(Some(&serde_json::json!({}))));
        assert!(!has_configured_pubkey(Some(
            &serde_json::json!({ "pubkey": "" })
        )));
        assert!(!has_configured_pubkey(Some(
            &serde_json::json!({ "pubkey": "   \n " })
        )));
        assert!(has_configured_pubkey(Some(
            &serde_json::json!({ "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6..." })
        )));
    }

    #[test]
    fn install_guard_prevents_concurrent_installs_and_releases_on_drop() {
        let first = InstallGuard::acquire().expect("first acquire");
        let second = InstallGuard::acquire();
        assert!(second.is_err());
        drop(first);
        let third = InstallGuard::acquire();
        assert!(third.is_ok());
    }
}
