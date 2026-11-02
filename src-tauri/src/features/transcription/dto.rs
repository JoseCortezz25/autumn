//! IPC contracts for transcription (camelCase JSON).

use super::ports::TranscriptionJob;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TranscriptionRequest {
    pub meeting_id: String,
}

/// Stored state of one meeting's transcription.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionStatusDto {
    pub meeting_id: String,
    /// `queued`, `preparing_model`, `downloading_model`, `loading_model`,
    /// `transcribing`, `done`, `failed` or `cancelled`.
    pub state: &'static str,
    /// 0..=100; meaningful while downloading and transcribing.
    pub progress: u8,
    pub bytes_done: i64,
    /// `null` when the download size is unknown or not downloading.
    pub bytes_total: Option<i64>,
    pub model_id: Option<String>,
    /// Detected language code (for example `es`), set when done.
    pub language: Option<String>,
    /// Stable failure code when failed, otherwise `null`.
    pub error_code: Option<&'static str>,
}

impl From<TranscriptionJob> for TranscriptionStatusDto {
    fn from(job: TranscriptionJob) -> Self {
        Self {
            meeting_id: job.meeting_id,
            state: job.state.as_str(),
            progress: job.progress,
            bytes_done: job.bytes_done,
            bytes_total: job.bytes_total,
            model_id: job.model_id,
            language: job.language,
            error_code: job.error_code.map(|code| code.as_str()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::transcription::domain::{FailureCode, JobState};

    #[test]
    fn status_serializes_camel_case_fields_and_stable_codes() {
        let dto = TranscriptionStatusDto::from(TranscriptionJob {
            meeting_id: "8f1c2d3e-4a5b-4c6d-8e7f-900112233445".into(),
            state: JobState::Failed,
            progress: 0,
            bytes_done: 0,
            bytes_total: None,
            model_id: Some("small".into()),
            language: None,
            error_code: Some(FailureCode::DownloadFailed),
            requested_at: 1,
            updated_at: 2,
        });
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["meetingId"], "8f1c2d3e-4a5b-4c6d-8e7f-900112233445");
        assert_eq!(value["state"], "failed");
        assert_eq!(value["errorCode"], "download_failed");
        assert_eq!(value["modelId"], "small");
        assert!(value["bytesTotal"].is_null());
        assert!(value.get("meeting_id").is_none());
    }

    #[test]
    fn requests_reject_unknown_fields() {
        let ok: Result<TranscriptionRequest, _> =
            serde_json::from_value(serde_json::json!({ "meetingId": "x" }));
        assert!(ok.is_ok());
        let extra: Result<TranscriptionRequest, _> =
            serde_json::from_value(serde_json::json!({ "meetingId": "x", "path": "/etc" }));
        assert!(extra.is_err());
    }
}
