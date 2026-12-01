//! IPC contracts for databases (camelCase JSON). Column type is a string on the
//! wire and a closed enum in the domain.

use super::domain::{Column, ColumnType, Database, DatabaseView};
use super::ports::DatabaseSummary;
use super::service::DatabaseRow;
use crate::features::notes::dto::NoteDto;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewColumnRequest {
    pub name: String,
    #[serde(rename = "type")]
    pub column_type: String,
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDatabaseRequest {
    pub host_note_id: String,
    pub name: String,
    #[serde(default)]
    pub columns: Vec<NewColumnRequest>,
}

/// One row of a Markdown table: its title (the first cell) and the values of
/// the text columns, in column order.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableRowRequest {
    pub title: String,
    pub values: Vec<String>,
}

/// Creates a database with text columns and its rows from a Markdown table.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDatabaseFromTableRequest {
    pub host_note_id: String,
    pub name: String,
    /// Names of the text columns; the title column is not one of them.
    pub columns: Vec<String>,
    pub rows: Vec<TableRowRequest>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetDatabaseRequest {
    pub database_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDatabaseRowRequest {
    pub database_id: String,
    pub title: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateRowPropertiesRequest {
    pub note_id: String,
    /// Patch: a value sets the column; `null` clears it. Unknown column keys are rejected.
    pub properties: Map<String, Value>,
    pub expected_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoveRowToDatabaseRequest {
    pub note_id: String,
    pub target_database_id: String,
    pub expected_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnlinkRowRequest {
    pub note_id: String,
    pub expected_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteDatabaseRequest {
    pub database_id: String,
}

/// Every schema mutation carries the `schemaVersion` the client last read.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AddDatabaseColumnRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub name: String,
    #[serde(rename = "type")]
    pub column_type: String,
    pub options: Option<Vec<String>>,
    /// Index of the new column (0 = first); omitted or `null` appends it.
    pub position: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameDatabaseColumnRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangeDatabaseColumnTypeRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
    #[serde(rename = "type")]
    pub column_type: String,
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDatabaseColumnOptionsRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
    pub options: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeleteDatabaseColumnRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReorderDatabaseColumnsRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    /// Must list every current column id exactly once, in the new order.
    pub column_ids: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameDatabaseRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DatabaseSortRequest {
    /// A column id, `title` or `createdAt`.
    pub key: String,
    /// `ascending` or `descending`.
    pub direction: String,
}

/// Replaces the whole table view; guarded by the `viewVersion` the client read.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDatabaseViewRequest {
    pub database_id: String,
    pub expected_view_version: i64,
    pub hidden_column_ids: Vec<String>,
    /// `null` (or omitted) lists rows in creation order.
    pub sort: Option<DatabaseSortRequest>,
    /// Column key (`title` or a column id) to width in pixels. Omitted: none.
    #[serde(default)]
    pub column_widths: BTreeMap<String, i64>,
}

/// Renames a row without touching its content.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameDatabaseRowRequest {
    pub note_id: String,
    pub title: String,
    pub expected_version: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnDto {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub column_type: String,
    /// Present only for `select` columns.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
}

impl From<Column> for ColumnDto {
    fn from(column: Column) -> Self {
        let is_select = column.column_type == ColumnType::Select;
        Self {
            id: column.id.as_str().to_owned(),
            name: column.name.as_str().to_owned(),
            column_type: column.column_type.as_str().to_owned(),
            options: is_select.then_some(column.options),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSortDto {
    pub key: String,
    pub direction: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseViewDto {
    /// Columns hidden in the table (existing columns only).
    pub hidden_column_ids: Vec<String>,
    /// `null`: rows in creation order.
    pub sort: Option<DatabaseSortDto>,
    /// Resized columns: `title` or a column id to its width in pixels.
    pub column_widths: BTreeMap<String, u32>,
}

impl From<DatabaseView> for DatabaseViewDto {
    fn from(view: DatabaseView) -> Self {
        Self {
            hidden_column_ids: view
                .hidden_column_ids
                .iter()
                .map(|id| id.as_str().to_owned())
                .collect(),
            sort: view.sort.map(|sort| DatabaseSortDto {
                key: sort.key.as_str().to_owned(),
                direction: sort.direction.as_str().to_owned(),
            }),
            column_widths: view
                .column_widths
                .iter()
                .map(|width| (width.key.as_str().to_owned(), width.width))
                .collect(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseDto {
    pub id: String,
    pub host_note_id: String,
    pub name: String,
    pub columns: Vec<ColumnDto>,
    /// Additive: pass back as `expectedSchemaVersion` on every schema change.
    pub schema_version: i64,
    /// Additive: the table view (hidden columns and sort).
    pub view: DatabaseViewDto,
    /// Additive: pass back as `expectedViewVersion` on every view change.
    pub view_version: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<Database> for DatabaseDto {
    fn from(database: Database) -> Self {
        Self {
            id: database.id.as_str().to_owned(),
            host_note_id: database.host_note_id.as_str().to_owned(),
            name: database.name.as_str().to_owned(),
            columns: database.columns.into_iter().map(ColumnDto::from).collect(),
            schema_version: database.schema_version,
            view: DatabaseViewDto::from(database.view),
            view_version: database.view_version,
            created_at: database.created_at,
            updated_at: database.updated_at,
        }
    }
}

/// One entry of the workspace-wide database list (move targets, no columns).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSummaryDto {
    pub id: String,
    pub name: String,
    pub host_note_id: String,
    pub host_title: String,
    pub schema_version: i64,
    pub column_count: usize,
}

impl From<DatabaseSummary> for DatabaseSummaryDto {
    fn from(summary: DatabaseSummary) -> Self {
        Self {
            id: summary.id.as_str().to_owned(),
            name: summary.name.as_str().to_owned(),
            host_note_id: summary.host_note_id.as_str().to_owned(),
            host_title: summary.host_title,
            schema_version: summary.schema_version,
            column_count: summary.column_count,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRowDto {
    #[serde(flatten)]
    pub note: NoteDto,
    /// Additive: ids of columns whose stored value does not fit the current column
    /// (wrong type, or a select value that is not an option). The raw value is kept
    /// in the note's `properties`; the UI shows the cell as empty.
    pub invalid_column_ids: Vec<String>,
}

impl From<DatabaseRow> for DatabaseRowDto {
    fn from(row: DatabaseRow) -> Self {
        Self {
            note: NoteDto::from(row.note),
            invalid_column_ids: row.invalid_column_ids,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRowsDto {
    pub database: DatabaseDto,
    pub rows: Vec<DatabaseRowDto>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::databases::domain::{
        BoundedName, ColumnId, ColumnWidth, ColumnWidthKey, DatabaseId, SortDirection, SortKey,
        ViewSort,
    };
    use crate::features::notes::domain::NoteId;
    use serde_json::json;

    #[test]
    fn database_dto_carries_the_view_in_camel_case() {
        let column_id = ColumnId::generate();
        let database = Database {
            id: DatabaseId::generate(),
            host_note_id: NoteId::generate(),
            name: BoundedName::from_stored("Db".into()),
            columns: vec![Column {
                id: column_id.clone(),
                name: BoundedName::from_stored("Link".into()),
                column_type: ColumnType::Url,
                options: Vec::new(),
            }],
            schema_version: 3,
            view: DatabaseView {
                hidden_column_ids: vec![column_id.clone()],
                sort: Some(ViewSort {
                    key: SortKey::CreatedAt,
                    direction: SortDirection::Descending,
                }),
                column_widths: vec![ColumnWidth {
                    key: ColumnWidthKey::Title,
                    width: 320,
                }],
            },
            view_version: 2,
            created_at: 1,
            updated_at: 2,
        };
        let value = serde_json::to_value(DatabaseDto::from(database)).expect("json");
        assert_eq!(value["columns"][0]["type"], json!("url"));
        assert_eq!(
            value["view"],
            json!({
                "hiddenColumnIds": [column_id.as_str()],
                "sort": { "key": "createdAt", "direction": "descending" },
                "columnWidths": { "title": 320 }
            })
        );
        assert_eq!(value["viewVersion"], json!(2));
        assert_eq!(value["schemaVersion"], json!(3));
    }

    #[test]
    fn view_and_rename_requests_read_camel_case_and_reject_unknown_fields() {
        let view: UpdateDatabaseViewRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedViewVersion": 1,
            "hiddenColumnIds": ["c"],
            "sort": { "key": "title", "direction": "ascending" }
        }))
        .expect("view request");
        assert_eq!(view.expected_view_version, 1);
        assert_eq!(view.sort.expect("sort").key, "title");
        assert!(view.column_widths.is_empty(), "omitted widths are empty");
        let sized: UpdateDatabaseViewRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedViewVersion": 1,
            "hiddenColumnIds": [],
            "sort": null,
            "columnWidths": { "title": 240 }
        }))
        .expect("widths request");
        assert_eq!(sized.column_widths.get("title"), Some(&240));
        let cleared: UpdateDatabaseViewRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedViewVersion": 1,
            "hiddenColumnIds": [],
            "sort": null
        }))
        .expect("cleared sort");
        assert!(cleared.sort.is_none());
        assert!(
            serde_json::from_value::<UpdateDatabaseViewRequest>(json!({
                "databaseId": "d",
                "expectedViewVersion": 1,
                "hiddenColumnIds": [],
                "filter": []
            }))
            .is_err()
        );
        let rename: RenameDatabaseRowRequest = serde_json::from_value(json!({
            "noteId": "n",
            "title": "Task",
            "expectedVersion": 4
        }))
        .expect("rename request");
        assert_eq!(
            (rename.title.as_str(), rename.expected_version),
            ("Task", 4)
        );
        let add: AddDatabaseColumnRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 1,
            "name": "Email",
            "type": "email",
            "position": 0
        }))
        .expect("add request");
        assert_eq!(add.position, Some(0));
    }

    #[test]
    fn create_database_from_table_request_reads_camel_case_and_rejects_unknown_fields() {
        let request: CreateDatabaseFromTableRequest = serde_json::from_value(json!({
            "hostNoteId": "h",
            "name": "Database",
            "columns": ["Owner", "Due"],
            "rows": [
                { "title": "Write spec", "values": ["Ana", "Friday"] },
                { "title": "", "values": [] }
            ]
        }))
        .expect("table request");
        assert_eq!(request.host_note_id, "h");
        assert_eq!(request.name, "Database");
        assert_eq!(request.columns, vec!["Owner", "Due"]);
        assert_eq!(request.rows.len(), 2);
        assert_eq!(request.rows[0].title, "Write spec");
        assert_eq!(request.rows[0].values, vec!["Ana", "Friday"]);
        assert!(request.rows[1].values.is_empty());
        let unknown_top = json!({
            "hostNoteId": "h",
            "name": "Database",
            "columns": [],
            "rows": [],
            "host_note_id": "h"
        });
        assert!(serde_json::from_value::<CreateDatabaseFromTableRequest>(unknown_top).is_err());
        let unknown_in_row = json!({
            "hostNoteId": "h",
            "name": "Database",
            "columns": [],
            "rows": [{ "title": "Row", "values": [], "properties": {} }]
        });
        assert!(serde_json::from_value::<CreateDatabaseFromTableRequest>(unknown_in_row).is_err());
        let missing_rows = json!({ "hostNoteId": "h", "name": "Database", "columns": [] });
        assert!(serde_json::from_value::<CreateDatabaseFromTableRequest>(missing_rows).is_err());
    }
}
