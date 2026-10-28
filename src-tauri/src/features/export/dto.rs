//! IPC contracts for exporting notes as `.md` files.

use super::service::ExportReport;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportNoteRequest {
    pub note_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportGroupRequest {
    pub group_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportOutcomeDto {
    Completed,
    /// The user dismissed the folder picker; nothing was written.
    Cancelled,
}

/// Result of an export. Only counts and the name (never the path) of the
/// folder that received the files cross the boundary.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResultDto {
    pub outcome: ExportOutcomeDto,
    pub notes_written: u32,
    pub images_written: u32,
    pub missing_images: u32,
    pub folder_name: Option<String>,
}

impl ExportResultDto {
    pub fn cancelled() -> Self {
        Self {
            outcome: ExportOutcomeDto::Cancelled,
            notes_written: 0,
            images_written: 0,
            missing_images: 0,
            folder_name: None,
        }
    }
}

impl From<ExportReport> for ExportResultDto {
    fn from(report: ExportReport) -> Self {
        Self {
            outcome: ExportOutcomeDto::Completed,
            notes_written: report.notes_written,
            images_written: report.images_written,
            missing_images: report.missing_images,
            folder_name: Some(report.folder_name),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_wire_format_is_camel_case() {
        let report = ExportReport {
            notes_written: 2,
            images_written: 1,
            missing_images: 0,
            folder_name: "Work".to_owned(),
        };
        assert_eq!(
            serde_json::to_value(ExportResultDto::from(report)).expect("json"),
            serde_json::json!({
                "outcome": "completed",
                "notesWritten": 2,
                "imagesWritten": 1,
                "missingImages": 0,
                "folderName": "Work"
            })
        );
        assert_eq!(
            serde_json::to_value(ExportResultDto::cancelled()).expect("json")["outcome"],
            "cancelled"
        );
        let request: ExportGroupRequest =
            serde_json::from_value(serde_json::json!({ "groupId": "g" })).expect("parse");
        assert_eq!(request.group_id, "g");
        assert!(
            serde_json::from_value::<ExportNoteRequest>(
                serde_json::json!({ "noteId": "n", "path": "/tmp" })
            )
            .is_err()
        );
    }
}
