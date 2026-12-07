//! IPC contracts for databases (camelCase JSON). Column type is a string on the
//! wire and a closed enum in the domain.

use super::domain::{Column, ColumnType, Database, DatabaseView};
use super::ports::DatabaseSummary;
use super::service::DatabaseRow;
use crate::features::notes::dto::{NoteDto, NotePlacementDto};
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
    /// Option name -> color for the options above (select only); an option it
    /// does not name is `default` (or keeps its color on a type change).
    #[serde(default)]
    pub option_colors: Option<BTreeMap<String, String>>,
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
    /// Places the new row next to a row of the same database; omitted appends it.
    pub anchor: Option<RowAnchorRequest>,
}

/// A row of the same database and the side of it a row lands on.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RowAnchorRequest {
    pub note_id: String,
    pub placement: NotePlacementDto,
}

/// Moves a row before or after another row of its database (manual order).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReorderDatabaseRowRequest {
    pub database_id: String,
    pub note_id: String,
    pub expected_version: i64,
    pub anchor: RowAnchorRequest,
}

/// Names 1 to 500 distinct rows of one database for a bulk action.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DatabaseRowsRequest {
    pub database_id: String,
    pub note_ids: Vec<String>,
}

/// The rows a bulk delete actually removed (rows already gone are left out).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletedRowsDto {
    pub deleted_note_ids: Vec<String>,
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
    /// Option name -> color for the options above (select only); an option it
    /// does not name is `default` (or keeps its color on a type change).
    #[serde(default)]
    pub option_colors: Option<BTreeMap<String, String>>,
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
    /// Option name -> color for the options above (select only); an option it
    /// does not name is `default` (or keeps its color on a type change).
    #[serde(default)]
    pub option_colors: Option<BTreeMap<String, String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDatabaseColumnOptionsRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
    pub options: Vec<String>,
    /// Option name -> color. Omitted (or an option it does not name) keeps the
    /// option's current color; a new option without one is `default`.
    #[serde(default)]
    pub option_colors: Option<BTreeMap<String, String>>,
}

/// Renames one select option; rows holding the old name get the new one.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RenameDatabaseSelectOptionRequest {
    pub database_id: String,
    pub expected_schema_version: i64,
    pub column_id: String,
    pub name: String,
    pub new_name: String,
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
    /// Present only for `select` columns: option names, in order.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    /// Present only for `select` columns: the color of every option, by name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub option_colors: Option<BTreeMap<String, String>>,
}

impl From<Column> for ColumnDto {
    fn from(column: Column) -> Self {
        let is_select = column.column_type == ColumnType::Select;
        let names = column
            .options
            .iter()
            .map(|option| option.name.clone())
            .collect();
        let colors = column
            .options
            .iter()
            .map(|option| (option.name.clone(), option.color.as_str().to_owned()))
            .collect();
        Self {
            id: column.id.as_str().to_owned(),
            name: column.name.as_str().to_owned(),
            column_type: column.column_type.as_str().to_owned(),
            options: is_select.then_some(names),
            option_colors: is_select.then_some(colors),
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
    fn row_order_and_bulk_requests_read_camel_case_and_reject_unknown_fields() {
        let create: CreateDatabaseRowRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "anchor": { "noteId": "n", "placement": "before" }
        }))
        .expect("create with anchor");
        let anchor = create.anchor.expect("anchor");
        assert_eq!(
            (anchor.note_id.as_str(), anchor.placement),
            ("n", NotePlacementDto::Before)
        );
        let plain: CreateDatabaseRowRequest =
            serde_json::from_value(json!({ "databaseId": "d" })).expect("create");
        assert!(plain.anchor.is_none() && plain.title.is_none());

        let reorder: ReorderDatabaseRowRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "noteId": "r",
            "expectedVersion": 3,
            "anchor": { "noteId": "a", "placement": "after" }
        }))
        .expect("reorder");
        assert_eq!(reorder.expected_version, 3);
        assert_eq!(reorder.anchor.placement, NotePlacementDto::After);
        assert!(
            serde_json::from_value::<ReorderDatabaseRowRequest>(json!({
                "databaseId": "d",
                "noteId": "r",
                "expectedVersion": 3,
                "anchor": { "noteId": "a", "placement": "inside" }
            }))
            .is_err()
        );

        let bulk: DatabaseRowsRequest =
            serde_json::from_value(json!({ "databaseId": "d", "noteIds": ["a", "b"] }))
                .expect("bulk");
        assert_eq!(bulk.note_ids, vec!["a".to_owned(), "b".to_owned()]);
        assert!(
            serde_json::from_value::<DatabaseRowsRequest>(
                json!({ "databaseId": "d", "noteIds": [], "extra": 1 })
            )
            .is_err()
        );

        let deleted = DeletedRowsDto {
            deleted_note_ids: vec!["a".into()],
        };
        assert_eq!(
            serde_json::to_value(deleted).expect("json"),
            json!({ "deletedNoteIds": ["a"] })
        );
    }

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
    fn select_columns_expose_option_names_and_colors_in_camel_case() {
        use crate::features::databases::domain::{OptionColor, SelectOption};
        let column = Column {
            id: ColumnId::generate(),
            name: BoundedName::from_stored("Status".into()),
            column_type: ColumnType::Select,
            options: vec![
                SelectOption {
                    name: "Todo".into(),
                    color: OptionColor::Default,
                },
                SelectOption {
                    name: "Done".into(),
                    color: OptionColor::Green,
                },
            ],
        };
        let value = serde_json::to_value(ColumnDto::from(column)).expect("json");
        assert_eq!(value["options"], json!(["Todo", "Done"]));
        assert_eq!(
            value["optionColors"],
            json!({ "Todo": "default", "Done": "green" })
        );
        let text = Column {
            id: ColumnId::generate(),
            name: BoundedName::from_stored("Notes".into()),
            column_type: ColumnType::Text,
            options: Vec::new(),
        };
        let value = serde_json::to_value(ColumnDto::from(text)).expect("json");
        assert!(value.get("options").is_none());
        assert!(value.get("optionColors").is_none());
    }

    #[test]
    fn column_requests_accept_optional_option_colors() {
        let added: AddDatabaseColumnRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 1,
            "name": "Status",
            "type": "select",
            "options": ["Todo", "Done"],
            "optionColors": { "Todo": "gray", "Done": "green" }
        }))
        .expect("add request");
        let colors = added.option_colors.expect("colors");
        assert_eq!(colors.get("Done"), Some(&"green".to_owned()));
        let changed: ChangeDatabaseColumnTypeRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 1,
            "columnId": "c",
            "type": "select",
            "options": ["Todo"],
            "optionColors": { "Todo": "red" }
        }))
        .expect("change request");
        assert!(changed.option_colors.is_some());
        let created: CreateDatabaseRequest = serde_json::from_value(json!({
            "hostNoteId": "n",
            "name": "Tasks",
            "columns": [
                { "name": "Status", "type": "select", "options": ["Todo"] },
                {
                    "name": "Stage",
                    "type": "select",
                    "options": ["Todo"],
                    "optionColors": { "Todo": "blue" }
                }
            ]
        }))
        .expect("create request");
        assert!(created.columns[0].option_colors.is_none());
        assert!(created.columns[1].option_colors.is_some());
    }

    #[test]
    fn option_requests_accept_legacy_names_colors_and_renames() {
        let legacy: UpdateDatabaseColumnOptionsRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 1,
            "columnId": "c",
            "options": ["Todo"]
        }))
        .expect("legacy request");
        assert!(legacy.option_colors.is_none());
        let colored: UpdateDatabaseColumnOptionsRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 1,
            "columnId": "c",
            "options": ["Todo"],
            "optionColors": { "Todo": "red" }
        }))
        .expect("colored request");
        assert_eq!(
            colored.option_colors.expect("colors").get("Todo"),
            Some(&"red".to_owned())
        );
        let rename: RenameDatabaseSelectOptionRequest = serde_json::from_value(json!({
            "databaseId": "d",
            "expectedSchemaVersion": 2,
            "columnId": "c",
            "name": "Todo",
            "newName": "Later"
        }))
        .expect("rename request");
        assert_eq!(
            (rename.name.as_str(), rename.new_name.as_str()),
            ("Todo", "Later")
        );
        assert!(
            serde_json::from_value::<RenameDatabaseSelectOptionRequest>(json!({
                "databaseId": "d",
                "expectedSchemaVersion": 2,
                "columnId": "c",
                "name": "Todo",
                "new_name": "Later"
            }))
            .is_err()
        );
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
