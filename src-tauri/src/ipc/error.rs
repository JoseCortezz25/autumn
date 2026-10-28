//! Application error type and its public IPC representation (`AppErrorDto`).

use serde::Serialize;
use std::fmt;

/// Stable public error codes shared by UI commands and (future) MCP tools.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorCode {
    ValidationFailed,
    NotFound,
    Conflict,
    PermissionDenied,
    StorageError,
    InternalError,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ValidationFailed => "validation_failed",
            Self::NotFound => "not_found",
            Self::Conflict => "conflict",
            Self::PermissionDenied => "permission_denied",
            Self::StorageError => "storage_error",
            Self::InternalError => "internal_error",
        }
    }

    fn is_retryable(self) -> bool {
        matches!(self, Self::StorageError | Self::Conflict)
    }
}

/// Internal application error. `message` must be safe to show (no SQL, paths, or content).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::ValidationFailed, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Conflict, message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::PermissionDenied, message)
    }

    pub fn storage(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::StorageError, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InternalError, message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code.as_str(), self.message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        // Never leak SQL or file paths: keep only a generic message publicly.
        eprintln!("[notacion] storage failure: {error}");
        Self::storage("The local database operation failed.")
    }
}

/// Error contract returned by every Tauri command.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppErrorDto {
    pub code: String,
    pub message: String,
    pub retryable: bool,
    pub request_id: String,
}

impl From<AppError> for AppErrorDto {
    fn from(error: AppError) -> Self {
        let request_id = uuid::Uuid::new_v4().to_string();
        eprintln!(
            "[notacion] request {request_id} failed with {}",
            error.code.as_str()
        );
        Self {
            code: error.code.as_str().to_owned(),
            message: error.message,
            retryable: error.code.is_retryable(),
            request_id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_error_dto_serializes_camel_case() {
        let dto = AppErrorDto::from(AppError::conflict("changed"));
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["code"], "conflict");
        assert_eq!(value["message"], "changed");
        assert_eq!(value["retryable"], true);
        assert!(value["requestId"].is_string());
        assert!(value.get("request_id").is_none());
    }

    #[test]
    fn rusqlite_errors_map_to_storage_error() {
        let error = AppError::from(rusqlite::Error::QueryReturnedNoRows);
        assert_eq!(error.code, ErrorCode::StorageError);
    }
}
