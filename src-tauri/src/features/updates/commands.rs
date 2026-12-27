//! Tauri input adapter for application updates.

use super::dto::{UpdateCheckResultDto, UpdaterInfoDto};
use super::service;
use crate::ipc::error::AppErrorDto;
use tauri::AppHandle;

#[tauri::command]
pub fn get_updater_info(app: AppHandle) -> Result<UpdaterInfoDto, AppErrorDto> {
    Ok(service::get_updater_info(&app))
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateCheckResultDto, AppErrorDto> {
    service::check_for_update(&app).await.map_err(Into::into)
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), AppErrorDto> {
    service::install_update(&app).await.map_err(Into::into)
}
