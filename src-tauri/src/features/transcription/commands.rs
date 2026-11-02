//! Tauri input adapter for transcription. Blocking database work runs off the
//! async executor; the worker thread itself is owned by `AppState`.

use super::dto::{TranscriptionRequest, TranscriptionStatusDto};
use super::service;
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::run_blocking;
use tauri::State;

#[tauri::command]
pub async fn start_transcription(
    state: State<'_, AppState>,
    request: TranscriptionRequest,
) -> Result<TranscriptionStatusDto, AppErrorDto> {
    let meetings = state.meeting_repository();
    let repository = state.transcription_repository();
    let worker = state.transcription_worker();
    run_blocking(move || {
        service::start_transcription(&meetings, &repository, &worker, &request.meeting_id)
            .map(TranscriptionStatusDto::from)
    })
    .await
}

#[tauri::command]
pub async fn get_transcription_status(
    state: State<'_, AppState>,
    request: TranscriptionRequest,
) -> Result<Option<TranscriptionStatusDto>, AppErrorDto> {
    let repository = state.transcription_repository();
    run_blocking(move || {
        service::get_transcription_status(&repository, &request.meeting_id)
            .map(|job| job.map(TranscriptionStatusDto::from))
    })
    .await
}

#[tauri::command]
pub async fn cancel_transcription(
    state: State<'_, AppState>,
    request: TranscriptionRequest,
) -> Result<TranscriptionStatusDto, AppErrorDto> {
    let repository = state.transcription_repository();
    let worker = state.transcription_worker();
    run_blocking(move || {
        service::cancel_transcription(&repository, &worker, &request.meeting_id)
            .map(TranscriptionStatusDto::from)
    })
    .await
}
