//! IPC contracts for notes (camelCase JSON).

use super::domain::{Note, NoteSummary};
use crate::features::groups::domain::GroupId;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetNoteRequest {
    pub note_id: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateNoteRequest {
    pub title: Option<String>,
    pub content: Option<String>,
    pub group_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateNoteRequest {
    pub note_id: String,
    pub title: String,
    pub content: String,
    pub expected_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteNoteRequest {
    pub note_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoveNoteToGroupRequest {
    pub note_id: String,
    /// `null` moves the note to "Ungrouped".
    pub group_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchNotesRequest {
    pub query: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDto {
    pub id: String,
    pub title: String,
    pub content: String,
    pub group_id: Option<String>,
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<Note> for NoteDto {
    fn from(note: Note) -> Self {
        Self {
            id: note.id.as_str().to_owned(),
            title: note.title,
            content: note.content,
            group_id: note
                .group_id
                .as_ref()
                .map(|id| GroupId::as_str(id).to_owned()),
            version: note.version,
            created_at: note.created_at,
            updated_at: note.updated_at,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummaryDto {
    pub id: String,
    pub title: String,
    pub group_id: Option<String>,
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<NoteSummary> for NoteSummaryDto {
    fn from(note: NoteSummary) -> Self {
        Self {
            id: note.id.as_str().to_owned(),
            title: note.title,
            group_id: note
                .group_id
                .as_ref()
                .map(|id| GroupId::as_str(id).to_owned()),
            version: note.version,
            created_at: note.created_at,
            updated_at: note.updated_at,
        }
    }
}

/// Payload of the `notes-changed` event (an invalidation signal only).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesChangedPayload {
    pub source: NotesChangeSource,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NotesChangeSource {
    /// Committed by another connection/process (e.g. the MCP server).
    External,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::notes::domain::NoteId;
    use serde_json::json;

    #[test]
    fn note_dto_uses_camel_case() {
        let dto = NoteDto::from(Note {
            id: NoteId::generate(),
            title: "T".into(),
            content: "C".into(),
            group_id: None,
            version: 4,
            created_at: 10,
            updated_at: 20,
        });
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["groupId"], serde_json::Value::Null);
        assert_eq!(value["version"], 4);
        assert_eq!(value["createdAt"], 10);
        assert_eq!(value["updatedAt"], 20);
    }

    #[test]
    fn update_request_parses_camel_case_and_rejects_unknown_fields() {
        let request: UpdateNoteRequest = serde_json::from_value(json!({
            "noteId": "id", "title": "t", "content": "c", "expectedVersion": 3
        }))
        .expect("parse");
        assert_eq!(request.expected_version, 3);
        assert!(
            serde_json::from_value::<UpdateNoteRequest>(json!({
                "noteId": "id", "title": "t", "content": "c", "expectedVersion": 3, "extra": 1
            }))
            .is_err()
        );
    }

    #[test]
    fn create_request_fields_are_optional() {
        let request: CreateNoteRequest = serde_json::from_value(json!({})).expect("parse");
        assert!(request.title.is_none() && request.group_id.is_none());
    }

    #[test]
    fn notes_changed_payload_shape() {
        let value = serde_json::to_value(NotesChangedPayload {
            source: NotesChangeSource::External,
        })
        .expect("serialize");
        assert_eq!(value, json!({ "source": "external" }));
    }
}
