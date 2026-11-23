//! Cross-cutting IPC helpers: error contract and blocking execution.

pub mod error;

use error::{AppError, AppErrorDto};
use tauri::ipc::Request;

/// Text value of a request header, `None` when absent. Binary commands (raw
/// body) carry their metadata in headers.
pub fn header_value(request: &Request<'_>, name: &str) -> Result<Option<String>, AppError> {
    match request.headers().get(name) {
        None => Ok(None),
        Some(value) => value
            .to_str()
            .map(|text| Some(text.to_owned()))
            .map_err(|_| AppError::validation("A request header is not valid text.")),
    }
}

/// Runs a synchronous (SQLite) operation on Tauri's blocking pool and maps the
/// result into the public IPC error contract. No lock is ever held across the
/// `.await`: the closure acquires and releases locks entirely inside the pool.
pub async fn run_blocking<T, F>(operation: F) -> Result<T, AppErrorDto>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, AppError> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(operation).await {
        Ok(result) => result.map_err(AppErrorDto::from),
        Err(_) => Err(AppErrorDto::from(AppError::internal(
            "The background task did not complete.",
        ))),
    }
}

/// Authority check: only the main window may call data commands. The capability
/// ACL already enforces this; this is defense in depth for binary uploads.
pub fn ensure_main_window(label: &str) -> Result<(), AppError> {
    if label == crate::app_state::MAIN_WINDOW_LABEL {
        Ok(())
    } else {
        Err(AppError::permission_denied(
            "This window is not allowed to perform the operation.",
        ))
    }
}
