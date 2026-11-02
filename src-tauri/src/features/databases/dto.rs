//! IPC contracts for databases (camelCase JSON). Column type is a string on the
//! wire and a closed enum in the domain.

use super::domain::{Column, ColumnType, Database};
use super::ports::DatabaseSummary;
use super::service::DatabaseRow;
use crate::features::notes::dto::NoteDto;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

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
pub struct DatabaseDto {
    pub id: String,
    pub host_note_id: String,
    pub name: String,
    pub columns: Vec<ColumnDto>,
    /// Additive: pass back as `expectedSchemaVersion` on every schema change.
    pub schema_version: i64,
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
