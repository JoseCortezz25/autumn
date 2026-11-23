//! IPC contracts for exporting notes as `.md` files and as PDFs.

use super::pdf_session::StartedPdfExport;
use super::service::{ExportReport, ExportScope};
use crate::ipc::error::AppError;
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

/// Which notes a PDF export covers (the same three scopes as `.md`).
#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ExportScopeDto {
    Note { note_id: String },
    Group { group_id: String },
    AllNotes,
}

impl ExportScopeDto {
    /// Validates the ids (shape only; existence is checked by the plan).
    pub fn into_scope(self) -> Result<ExportScope, AppError> {
        match self {
            Self::Note { note_id } => ExportScope::note(&note_id),
            Self::Group { group_id } => ExportScope::group(&group_id),
            Self::AllNotes => Ok(ExportScope::AllNotes),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BeginPdfExportRequest {
    pub scope: ExportScopeDto,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinishPdfExportRequest {
    pub session_id: String,
}

/// A note the webview renders as a PDF.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportNoteDto {
    pub note_id: String,
    pub title: String,
    pub content: String,
}

/// An open PDF export: an opaque id for `write_pdf_export_file` and
/// `finish_pdf_export`, and the notes to render (never a path).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportSessionDto {
    pub session_id: String,
    pub notes: Vec<PdfExportNoteDto>,
}

impl From<StartedPdfExport> for PdfExportSessionDto {
    fn from(started: StartedPdfExport) -> Self {
        Self {
            session_id: started.session_id,
            notes: started
                .notes
                .into_iter()
                .map(|note| PdfExportNoteDto {
                    note_id: note.id.as_str().to_owned(),
                    title: note.title,
                    content: note.content,
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOTE_ID: &str = "3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f";

    #[test]
    fn pdf_export_scope_is_a_camel_case_tagged_union() {
        let note: BeginPdfExportRequest = serde_json::from_value(serde_json::json!({
            "scope": { "kind": "note", "noteId": NOTE_ID }
        }))
        .expect("note scope");
        assert_eq!(
            note.scope.into_scope().expect("valid"),
            ExportScope::note(NOTE_ID).expect("id")
        );
        let group: BeginPdfExportRequest = serde_json::from_value(serde_json::json!({
            "scope": { "kind": "group", "groupId": NOTE_ID }
        }))
        .expect("group scope");
        assert!(matches!(group.scope, ExportScopeDto::Group { .. }));
        let all: BeginPdfExportRequest = serde_json::from_value(serde_json::json!({
            "scope": { "kind": "allNotes" }
        }))
        .expect("all scope");
        assert_eq!(
            all.scope.into_scope().expect("valid"),
            ExportScope::AllNotes
        );

        for rejected in [
            serde_json::json!({ "scope": { "kind": "note", "note_id": NOTE_ID } }),
            serde_json::json!({ "scope": { "kind": "note", "noteId": NOTE_ID, "path": "/tmp" } }),
            serde_json::json!({ "scope": { "kind": "folder" } }),
            serde_json::json!({ "scope": { "kind": "allNotes" }, "path": "/tmp" }),
        ] {
            assert!(serde_json::from_value::<BeginPdfExportRequest>(rejected).is_err());
        }
        let malformed: BeginPdfExportRequest = serde_json::from_value(serde_json::json!({
            "scope": { "kind": "note", "noteId": "../etc" }
        }))
        .expect("shape");
        assert!(malformed.scope.into_scope().is_err());
    }

    #[test]
    fn pdf_export_session_wire_format_is_camel_case() {
        let session = PdfExportSessionDto {
            session_id: "s".to_owned(),
            notes: vec![PdfExportNoteDto {
                note_id: NOTE_ID.to_owned(),
                title: "Plan".to_owned(),
                content: "# Plan".to_owned(),
            }],
        };
        assert_eq!(
            serde_json::to_value(session).expect("json"),
            serde_json::json!({
                "sessionId": "s",
                "notes": [{ "noteId": NOTE_ID, "title": "Plan", "content": "# Plan" }]
            })
        );
        assert_eq!(
            serde_json::to_value(Option::<PdfExportSessionDto>::None).expect("json"),
            serde_json::Value::Null
        );
        let finish: FinishPdfExportRequest =
            serde_json::from_value(serde_json::json!({ "sessionId": "s" })).expect("finish");
        assert_eq!(finish.session_id, "s");
        assert!(
            serde_json::from_value::<FinishPdfExportRequest>(
                serde_json::json!({ "session_id": "s" })
            )
            .is_err()
        );
    }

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
