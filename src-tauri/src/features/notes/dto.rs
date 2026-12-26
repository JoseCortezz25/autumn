//! IPC contracts for notes (camelCase JSON).

use super::domain::{
    Backlink, DailyNoteCount, Note, NoteGraph, NoteGraphLink, NoteStats, NoteSummary,
    NoteTitleEntry,
};
use super::ports::PageMarkerPlacement;
use crate::features::databases::domain::DatabaseId;
use crate::features::groups::domain::GroupId;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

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
    /// Existing note to create the page under; `null` creates a top-level note.
    pub parent_id: Option<String>,
    /// Who writes the page marker into the parent (contract §13); `append` when omitted.
    pub page_marker: Option<PageMarkerPlacementDto>,
    /// Explicit icon slug; omitted assigns a random icon (contract §3.3).
    pub icon: Option<String>,
    /// Explicit icon tint color; omitted assigns a random color when `icon` is omitted.
    pub icon_color: Option<String>,
}

/// Closed set mirroring `PageMarkerPlacement`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PageMarkerPlacementDto {
    /// The core appends the marker to the end of the parent's content.
    Append,
    /// The caller (the editor's `/page` command) inserts it itself.
    InsertedByCaller,
}

impl From<PageMarkerPlacementDto> for PageMarkerPlacement {
    fn from(value: PageMarkerPlacementDto) -> Self {
        match value {
            PageMarkerPlacementDto::Append => Self::AppendToParent,
            PageMarkerPlacementDto::InsertedByCaller => Self::InsertedByCaller,
        }
    }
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
pub struct PinNoteRequest {
    pub note_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnpinNoteRequest {
    pub note_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetNoteIconRequest {
    pub note_id: String,
    pub icon: Option<String>,
    pub icon_color: Option<String>,
}

/// Side of the anchor note the moved note lands on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NotePlacementDto {
    Before,
    After,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReorderNoteRequest {
    pub note_id: String,
    /// Top-level note the moved note is placed next to; its group is adopted.
    pub anchor_note_id: String,
    pub placement: NotePlacementDto,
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
pub struct MoveNoteToParentRequest {
    pub note_id: String,
    pub expected_version: i64,
    /// `null` makes the note top-level.
    pub parent_id: Option<String>,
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
    /// Additive: host note id, or `null` for a top-level note.
    pub parent_id: Option<String>,
    /// Additive: database id when this note is a row, otherwise `null`.
    pub database_id: Option<String>,
    /// Additive: row values keyed by column id (always a JSON object).
    pub properties: Map<String, Value>,
    /// Additive: when the note was pinned (Unix ms), `null` when not pinned.
    pub pinned_at: Option<i64>,
    /// Additive: Phosphor icon slug, or `null` for the default note icon.
    pub icon: Option<String>,
    /// Additive: closed palette tint color, or `null` for default.
    pub icon_color: Option<String>,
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
            parent_id: note.parent_id.as_ref().map(|id| id.as_str().to_owned()),
            database_id: note
                .database_id
                .as_ref()
                .map(|id| DatabaseId::as_str(id).to_owned()),
            properties: note.properties,
            pinned_at: note.pinned_at,
            icon: note.icon,
            icon_color: note.icon_color,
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
    pub parent_id: Option<String>,
    pub database_id: Option<String>,
    /// Additive: manual order among the top-level notes of its group.
    pub position: i64,
    /// Additive: when the note was pinned (Unix ms), `null` when not pinned.
    pub pinned_at: Option<i64>,
    /// Additive: Phosphor icon slug, or `null` for the default note icon.
    pub icon: Option<String>,
    /// Additive: closed palette tint color, or `null` for default.
    pub icon_color: Option<String>,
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
            parent_id: note.parent_id.as_ref().map(|id| id.as_str().to_owned()),
            database_id: note.database_id.as_ref().map(|id| id.as_str().to_owned()),
            position: note.position,
            pinned_at: note.pinned_at,
            icon: note.icon,
            icon_color: note.icon_color,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetBacklinksRequest {
    pub note_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolveNoteLinkRequest {
    /// Link target as typed inside `[[...]]`.
    pub title: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveNoteLinkResponse {
    /// `null` when no note has that title (an unresolved link).
    pub note_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteTitleDto {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub icon: Option<String>,
    pub icon_color: Option<String>,
}

impl From<NoteTitleEntry> for NoteTitleDto {
    fn from(entry: NoteTitleEntry) -> Self {
        Self {
            id: entry.id.as_str().to_owned(),
            title: entry.title,
            created_at: entry.created_at,
            icon: entry.icon,
            icon_color: entry.icon_color,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkDto {
    pub note: NoteSummaryDto,
    pub snippet: String,
    pub link_count: usize,
}

impl From<Backlink> for BacklinkDto {
    fn from(backlink: Backlink) -> Self {
        Self {
            note: NoteSummaryDto::from(backlink.source),
            snippet: backlink.snippet,
            link_count: backlink.link_count,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteGraphLinkDto {
    pub source_id: String,
    /// `null` for an unresolved ("ghost") target.
    pub target_id: Option<String>,
    pub target_key: String,
    pub target_title: String,
}

impl From<NoteGraphLink> for NoteGraphLinkDto {
    fn from(link: NoteGraphLink) -> Self {
        Self {
            source_id: link.source_id.as_str().to_owned(),
            target_id: link.target_id.as_ref().map(|id| id.as_str().to_owned()),
            target_key: link.target_key,
            target_title: link.target_title,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteGraphDto {
    pub notes: Vec<NoteSummaryDto>,
    pub links: Vec<NoteGraphLinkDto>,
}

impl From<NoteGraph> for NoteGraphDto {
    fn from(graph: NoteGraph) -> Self {
        Self {
            notes: graph.notes.into_iter().map(NoteSummaryDto::from).collect(),
            links: graph
                .links
                .into_iter()
                .map(NoteGraphLinkDto::from)
                .collect(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetNoteStatsRequest {
    /// Minutes east of UTC (`-new Date().getTimezoneOffset()` in the webview).
    pub tz_offset_minutes: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyNoteCountDto {
    /// Local calendar day, `YYYY-MM-DD`.
    pub day: String,
    pub count: i64,
}

impl From<DailyNoteCount> for DailyNoteCountDto {
    fn from(entry: DailyNoteCount) -> Self {
        Self {
            day: entry.day,
            count: entry.count,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteStatsDto {
    pub total_notes: i64,
    pub total_groups: i64,
    pub total_links: i64,
    /// Every day with at least one note created, ascending.
    pub daily_counts: Vec<DailyNoteCountDto>,
}

impl From<NoteStats> for NoteStatsDto {
    fn from(stats: NoteStats) -> Self {
        Self {
            total_notes: stats.total_notes,
            total_groups: stats.total_groups,
            total_links: stats.total_links,
            daily_counts: stats
                .daily_counts
                .into_iter()
                .map(DailyNoteCountDto::from)
                .collect(),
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
    /// Created by the quick-note overlay (same process, so no `data_version` change).
    QuickNote,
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
            parent_id: None,
            database_id: None,
            properties: Map::new(),
            pinned_at: None,
            icon: None,
            icon_color: None,
        });
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["groupId"], serde_json::Value::Null);
        assert_eq!(value["parentId"], serde_json::Value::Null);
        assert_eq!(value["databaseId"], serde_json::Value::Null);
        assert_eq!(value["properties"], json!({}));
        assert_eq!(value["version"], 4);
        assert_eq!(value["createdAt"], 10);
        assert_eq!(value["updatedAt"], 20);
        assert_eq!(value["pinnedAt"], serde_json::Value::Null);
        assert_eq!(value["icon"], serde_json::Value::Null);
        assert_eq!(value["iconColor"], serde_json::Value::Null);
        assert!(value.get("pinned_at").is_none());
        assert!(value.get("icon_color").is_none());
    }

    #[test]
    fn pinned_note_dtos_carry_pinned_at_in_camel_case() {
        let id = NoteId::generate();
        let note = serde_json::to_value(NoteDto::from(Note {
            id: id.clone(),
            title: "T".into(),
            content: String::new(),
            group_id: None,
            version: 1,
            created_at: 10,
            updated_at: 20,
            parent_id: None,
            database_id: None,
            properties: Map::new(),
            pinned_at: Some(30),
            icon: Some("rocket-launch".into()),
            icon_color: Some("purple".into()),
        }))
        .expect("serialize");
        assert_eq!(note["pinnedAt"], 30);
        assert_eq!(note["icon"], "rocket-launch");
        assert_eq!(note["iconColor"], "purple");

        let summary = serde_json::to_value(NoteSummaryDto::from(NoteSummary {
            id: id.clone(),
            title: "T".into(),
            group_id: None,
            version: 2,
            created_at: 10,
            updated_at: 20,
            parent_id: None,
            database_id: None,
            position: -1,
            pinned_at: Some(40),
            icon: Some("compass".into()),
            icon_color: Some("teal".into()),
        }))
        .expect("serialize");
        assert_eq!(
            summary,
            json!({
                "id": id.as_str(),
                "title": "T",
                "groupId": null,
                "version": 2,
                "createdAt": 10,
                "updatedAt": 20,
                "parentId": null,
                "databaseId": null,
                "position": -1,
                "pinnedAt": 40,
                "icon": "compass",
                "iconColor": "teal"
            })
        );
    }

    #[test]
    fn set_note_icon_request_parses_camel_case_and_rejects_unknown_fields() {
        let parsed: SetNoteIconRequest = serde_json::from_value(json!({
            "noteId": "a",
            "icon": "rocket-launch",
            "iconColor": "purple"
        }))
        .expect("parse set_note_icon");
        assert_eq!(parsed.note_id, "a");
        assert_eq!(parsed.icon.as_deref(), Some("rocket-launch"));
        assert_eq!(parsed.icon_color.as_deref(), Some("purple"));
        let cleared: SetNoteIconRequest = serde_json::from_value(json!({
            "noteId": "a",
            "icon": null,
            "iconColor": null
        }))
        .expect("parse reset");
        assert_eq!(cleared.icon, None);
        assert_eq!(cleared.icon_color, None);
        assert!(
            serde_json::from_value::<SetNoteIconRequest>(json!({
                "noteId": "a",
                "icon_color": "blue"
            }))
            .is_err()
        );
    }

    #[test]
    fn pin_requests_parse_camel_case_and_reject_unknown_fields() {
        let pin: PinNoteRequest =
            serde_json::from_value(json!({ "noteId": "a" })).expect("parse pin");
        assert_eq!(pin.note_id, "a");
        let unpin: UnpinNoteRequest =
            serde_json::from_value(json!({ "noteId": "b" })).expect("parse unpin");
        assert_eq!(unpin.note_id, "b");
        assert!(serde_json::from_value::<PinNoteRequest>(json!({ "note_id": "a" })).is_err());
        assert!(
            serde_json::from_value::<UnpinNoteRequest>(json!({ "noteId": "a", "pinnedAt": 1 }))
                .is_err()
        );
        assert!(serde_json::from_value::<PinNoteRequest>(json!({})).is_err());
    }

    #[test]
    fn reorder_request_parses_camel_case_placement() {
        let request: ReorderNoteRequest = serde_json::from_value(json!({
            "noteId": "a",
            "anchorNoteId": "b",
            "placement": "after"
        }))
        .expect("parse");
        assert_eq!(request.note_id, "a");
        assert_eq!(request.anchor_note_id, "b");
        assert_eq!(request.placement, NotePlacementDto::After);
        assert!(
            serde_json::from_value::<ReorderNoteRequest>(json!({
                "noteId": "a", "anchorNoteId": "b", "placement": "inside"
            }))
            .is_err()
        );
        assert!(
            serde_json::from_value::<ReorderNoteRequest>(json!({
                "note_id": "a", "anchorNoteId": "b", "placement": "before"
            }))
            .is_err()
        );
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
        assert!(request.page_marker.is_none());
    }

    #[test]
    fn create_request_reads_the_page_marker_placement() {
        let request: CreateNoteRequest =
            serde_json::from_value(json!({ "pageMarker": "insertedByCaller" })).expect("parse");
        assert_eq!(
            request.page_marker.map(PageMarkerPlacement::from),
            Some(PageMarkerPlacement::InsertedByCaller)
        );
        assert!(
            serde_json::from_value::<CreateNoteRequest>(json!({ "pageMarker": "cursor" })).is_err()
        );
    }

    #[test]
    fn link_dtos_use_camel_case() {
        let id = NoteId::generate();
        let link = serde_json::to_value(NoteGraphLinkDto::from(NoteGraphLink {
            source_id: id.clone(),
            target_id: None,
            target_key: "k".into(),
            target_title: "K".into(),
        }))
        .expect("serialize");
        assert_eq!(
            link,
            json!({ "sourceId": id.as_str(), "targetId": null, "targetKey": "k", "targetTitle": "K" })
        );
        let title = serde_json::to_value(NoteTitleDto::from(NoteTitleEntry {
            id: id.clone(),
            title: "T".into(),
            created_at: 5,
            icon: Some("leaf".into()),
            icon_color: Some("green".into()),
        }))
        .expect("serialize");
        assert_eq!(
            title,
            json!({
                "id": id.as_str(),
                "title": "T",
                "createdAt": 5,
                "icon": "leaf",
                "iconColor": "green"
            })
        );
        let resolved =
            serde_json::to_value(ResolveNoteLinkResponse { note_id: None }).expect("serialize");
        assert_eq!(resolved, json!({ "noteId": null }));
        let request: GetBacklinksRequest =
            serde_json::from_value(json!({ "noteId": "x" })).expect("parse");
        assert_eq!(request.note_id, "x");
        assert!(serde_json::from_value::<ResolveNoteLinkRequest>(json!({ "name": "x" })).is_err());
    }

    #[test]
    fn stats_dtos_use_camel_case() {
        let value = serde_json::to_value(NoteStatsDto::from(NoteStats {
            total_notes: 3,
            total_groups: 1,
            total_links: 2,
            daily_counts: vec![DailyNoteCount {
                day: "2026-10-12".into(),
                count: 3,
            }],
        }))
        .expect("serialize");
        assert_eq!(
            value,
            json!({
                "totalNotes": 3,
                "totalGroups": 1,
                "totalLinks": 2,
                "dailyCounts": [{ "day": "2026-10-12", "count": 3 }]
            })
        );
        let request: GetNoteStatsRequest =
            serde_json::from_value(json!({ "tzOffsetMinutes": -300 })).expect("parse");
        assert_eq!(request.tz_offset_minutes, -300);
        assert!(serde_json::from_value::<GetNoteStatsRequest>(json!({})).is_err());
        assert!(
            serde_json::from_value::<GetNoteStatsRequest>(json!({ "tzOffsetMinutes": 1.5 }))
                .is_err()
        );
        assert!(
            serde_json::from_value::<GetNoteStatsRequest>(
                json!({ "tzOffsetMinutes": 0, "extra": true })
            )
            .is_err()
        );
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
