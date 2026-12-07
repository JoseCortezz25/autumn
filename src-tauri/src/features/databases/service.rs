//! Database use cases, shared by UI commands and (future) MCP tools.
//!
//! Rules (see docs/contracts/notes-contract.md §10):
//! - Rows are child notes of the host with `database_id` set; both change together.
//! - Row property values are validated against the current columns; keys of other
//!   columns are never deleted.
//! - Move and unlink reparent ordinary child pages to the row's old parent. Database
//!   rows hosted by the row stay under it.

use super::domain::{
    Column, ColumnId, ColumnType, Database, DatabaseId, MAX_DATABASES_PER_HOST, NewColumn,
    SchemaChange, invalid_column_ids, parse_column_name, parse_column_widths, parse_database_name,
    parse_row_ids, parse_select_option_name, parse_select_options, parse_type_and_options,
    parse_view, validate_column_count, validate_property_value, validate_table_import_row_count,
};
use super::ports::{
    CreateDatabaseOutcome, CreateRowOutcome, DatabaseRepository, DatabaseSummary, DatabaseWithRows,
    DeleteRowsOutcome, DuplicateRowsOutcome, MoveRowOutcome, NewDatabase, NewRow, NewTableRow,
    RenameRowOutcome, ReorderRowOutcome, RowAnchor, RowCopy, RowWriteOutcome, SchemaWriteOutcome,
    UnlinkRowOutcome, ViewWriteOutcome,
};
use crate::features::notes::domain::{Note, NoteId, NotePlacement, NoteTitle};
use crate::features::notes::ports::NoteRepository;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// Column definition as received from the caller (ids are assigned here).
pub struct ColumnDefinition {
    pub name: String,
    pub column_type: String,
    pub options: Option<Vec<String>>,
    /// Option name -> color for the options above (select only).
    pub option_colors: Option<BTreeMap<String, String>>,
}

fn note_not_found() -> AppError {
    AppError::not_found("The note does not exist.")
}

fn database_not_found() -> AppError {
    AppError::not_found("The database does not exist.")
}

fn not_a_row() -> AppError {
    AppError::validation("The note is not a database row.")
}

fn version_conflict() -> AppError {
    AppError::conflict("The note was changed elsewhere. Reload it before saving again.")
}

fn anchor_not_found() -> AppError {
    AppError::not_found("The anchor row is not a row of this database.")
}

fn rows_changed_elsewhere() -> AppError {
    AppError::conflict("A row was moved to another database elsewhere. Reload the database.")
}

/// Parses a row anchor: a note id and the side of it a row lands on.
fn parse_anchor(anchor_note_id: &str, placement: NotePlacement) -> Result<RowAnchor, AppError> {
    Ok(RowAnchor {
        anchor_id: NoteId::parse(anchor_note_id)?,
        placement,
    })
}

fn validate_expected_version(expected_version: i64) -> Result<(), AppError> {
    if expected_version < 1 {
        return Err(AppError::validation("The expected version is not valid."));
    }
    Ok(())
}

pub fn create_database(
    repository: &dyn DatabaseRepository,
    host_note_id: &str,
    name: &str,
    columns: Vec<ColumnDefinition>,
) -> Result<Database, AppError> {
    let host_note_id = NoteId::parse(host_note_id)?;
    let name = parse_database_name(name)?;
    validate_column_count(columns.len())?;
    let columns = columns
        .iter()
        .map(|column| {
            NewColumn::parse(
                &column.name,
                &column.column_type,
                column.options.as_deref(),
                column.option_colors.as_ref(),
            )
        })
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|column| Column {
            id: ColumnId::generate(),
            name: column.name,
            column_type: column.column_type,
            options: column.options,
        })
        .collect();
    let outcome = repository.create(NewDatabase {
        id: DatabaseId::generate(),
        host_note_id,
        name,
        columns,
        now: now_millis(),
    })?;
    created_database(outcome)
}

fn created_database(outcome: CreateDatabaseOutcome) -> Result<Database, AppError> {
    match outcome {
        CreateDatabaseOutcome::Created(database) => Ok(*database),
        CreateDatabaseOutcome::HostNotFound => {
            Err(AppError::not_found("The host note does not exist."))
        }
        CreateDatabaseOutcome::LimitReached => Err(AppError::validation(format!(
            "A note can host at most {MAX_DATABASES_PER_HOST} databases."
        ))),
    }
}

/// One table row as received from the caller: its title and the values of the
/// text columns, in column order.
pub struct TableRowDefinition {
    pub title: String,
    pub values: Vec<String>,
}

/// Turns a Markdown table into a database hosted by `host_note_id`: one text
/// column per name in `column_names` (the table's first column is the row title,
/// so it is not one of them) and one row per table row, in order. A blank title
/// becomes the default title; an empty value is not stored (an empty cell), and
/// a missing one stays empty. Everything is validated before anything is written,
/// and the database, its columns and its rows are written in one transaction.
pub fn create_database_from_table(
    repository: &dyn DatabaseRepository,
    host_note_id: &str,
    name: &str,
    column_names: &[String],
    rows: &[TableRowDefinition],
) -> Result<Database, AppError> {
    let host_note_id = NoteId::parse(host_note_id)?;
    let name = parse_database_name(name)?;
    validate_column_count(column_names.len())?;
    validate_table_import_row_count(rows.len())?;
    let columns = column_names
        .iter()
        .map(|column_name| {
            Ok(Column {
                id: ColumnId::generate(),
                name: parse_column_name(column_name)?,
                column_type: ColumnType::Text,
                options: Vec::new(),
            })
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    let rows = rows
        .iter()
        .map(|row| parse_table_row(&columns, row))
        .collect::<Result<Vec<_>, _>>()?;
    let outcome = repository.create_with_rows(
        NewDatabase {
            id: DatabaseId::generate(),
            host_note_id,
            name,
            columns,
            now: now_millis(),
        },
        rows,
    )?;
    created_database(outcome)
}

fn parse_table_row(columns: &[Column], row: &TableRowDefinition) -> Result<NewTableRow, AppError> {
    if row.values.len() > columns.len() {
        return Err(AppError::validation(
            "A table row cannot have more values than the table has columns.",
        ));
    }
    let mut properties = Map::new();
    for (column, value) in columns.iter().zip(&row.values) {
        if value.is_empty() {
            continue;
        }
        let stored = validate_property_value(column, &Value::String(value.clone()))?;
        properties.insert(column.id.as_str().to_owned(), stored);
    }
    Ok(NewTableRow {
        id: NoteId::generate(),
        title: NoteTitle::parse_or_default(Some(&row.title))?,
        properties,
    })
}

/// Every database in the workspace, for move targets across hosts.
pub fn list_databases(
    repository: &dyn DatabaseRepository,
) -> Result<Vec<DatabaseSummary>, AppError> {
    repository.list()
}

pub fn get_database(
    repository: &dyn DatabaseRepository,
    database_id: &str,
) -> Result<Database, AppError> {
    let id = DatabaseId::parse(database_id)?;
    repository.get(&id)?.ok_or_else(database_not_found)
}

/// A row plus the ids of the columns whose stored value does not fit the schema.
/// The raw value stays in `note.properties`; the UI shows the cell as empty.
pub struct DatabaseRow {
    pub note: Note,
    pub invalid_column_ids: Vec<String>,
}

pub struct DatabaseRowsSnapshot {
    pub database: Database,
    pub rows: Vec<DatabaseRow>,
}

/// A database with its rows (rows are notes, so they carry properties).
pub fn list_database_rows(
    repository: &dyn DatabaseRepository,
    database_id: &str,
) -> Result<DatabaseRowsSnapshot, AppError> {
    let id = DatabaseId::parse(database_id)?;
    let DatabaseWithRows { database, rows } = repository
        .get_with_rows(&id)?
        .ok_or_else(database_not_found)?;
    let rows = rows
        .into_iter()
        .map(|note| {
            let invalid_column_ids = invalid_column_ids(&database, &note.properties);
            DatabaseRow {
                note,
                invalid_column_ids,
            }
        })
        .collect();
    Ok(DatabaseRowsSnapshot { database, rows })
}

/// Creates a row last in the database's manual order, or before/after `anchor`
/// (`(anchor row id, placement)`, a row of the same database).
pub fn create_database_row(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    title: Option<&str>,
    anchor: Option<(&str, NotePlacement)>,
) -> Result<Note, AppError> {
    let database_id = DatabaseId::parse(database_id)?;
    let title = NoteTitle::parse_or_default(title)?;
    let anchor = anchor
        .map(|(anchor_id, placement)| parse_anchor(anchor_id, placement))
        .transpose()?;
    let row = NewRow {
        id: NoteId::generate(),
        database_id,
        title,
        anchor,
        now: now_millis(),
    };
    match repository.create_row(row)? {
        CreateRowOutcome::Created(note) => Ok(*note),
        CreateRowOutcome::DatabaseNotFound => Err(database_not_found()),
        CreateRowOutcome::AnchorNotFound => Err(anchor_not_found()),
    }
}

/// Moves a row before or after another row of its database (contract §10.5).
/// Guarded by `expectedVersion` and by membership (a row that left the database is
/// `conflict`); neither `version` nor `updated_at` change.
pub fn reorder_database_row(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    note_id: &str,
    expected_version: i64,
    anchor_note_id: &str,
    placement: NotePlacement,
) -> Result<Note, AppError> {
    let database_id = DatabaseId::parse(database_id)?;
    let id = NoteId::parse(note_id)?;
    validate_expected_version(expected_version)?;
    let anchor = parse_anchor(anchor_note_id, placement)?;
    if anchor.anchor_id == id {
        return Err(AppError::validation(
            "A row cannot be placed next to itself.",
        ));
    }
    match repository.reorder_row(&id, &database_id, expected_version, &anchor)? {
        ReorderRowOutcome::Reordered(note) => Ok(*note),
        ReorderRowOutcome::NotFound => Err(note_not_found()),
        ReorderRowOutcome::VersionMismatch => Err(version_conflict()),
        ReorderRowOutcome::AnchorNotFound => Err(anchor_not_found()),
    }
}

/// Duplicates rows of one database in one transaction: each copy (same title,
/// content and values; new id, version 1, not pinned) is placed right after its
/// source. Resolves to the copies in the order of `note_ids`.
pub fn duplicate_database_rows(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    note_ids: &[String],
) -> Result<Vec<Note>, AppError> {
    let database_id = DatabaseId::parse(database_id)?;
    let copies: Vec<RowCopy> = parse_row_ids(note_ids)?
        .into_iter()
        .map(|source_id| RowCopy {
            source_id,
            copy_id: NoteId::generate(),
        })
        .collect();
    match repository.duplicate_rows(&database_id, &copies, now_millis())? {
        DuplicateRowsOutcome::Duplicated(notes) => Ok(notes),
        DuplicateRowsOutcome::DatabaseNotFound => Err(database_not_found()),
        DuplicateRowsOutcome::RowNotFound => Err(note_not_found()),
        DuplicateRowsOutcome::NotInDatabase => Err(rows_changed_elsewhere()),
    }
}

/// Permanently deletes rows of one database (with their child pages, like any
/// note) in one transaction. Rows already gone are skipped; a named note that is
/// not a row of the database refuses the whole call (`conflict`). Resolves to
/// the ids actually deleted.
pub fn delete_database_rows(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    note_ids: &[String],
) -> Result<Vec<NoteId>, AppError> {
    let database_id = DatabaseId::parse(database_id)?;
    let ids = parse_row_ids(note_ids)?;
    match repository.delete_rows(&database_id, &ids)? {
        DeleteRowsOutcome::Deleted(ids) => Ok(ids),
        DeleteRowsOutcome::DatabaseNotFound => Err(database_not_found()),
        DeleteRowsOutcome::NotInDatabase => Err(rows_changed_elsewhere()),
    }
}

/// Applies a property patch: a value sets its column (validated against the schema),
/// `null` clears it. Keys that are not columns of the row's database are rejected;
/// stored values of other keys are kept untouched.
pub fn update_row_properties(
    notes: &dyn NoteRepository,
    databases: &dyn DatabaseRepository,
    note_id: &str,
    patch: Map<String, Value>,
    expected_version: i64,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    validate_expected_version(expected_version)?;
    let note = notes.get(&id)?.ok_or_else(note_not_found)?;
    let database_id = note.database_id.clone().ok_or_else(not_a_row)?;
    if note.version != expected_version {
        return Err(version_conflict());
    }
    let database = databases
        .get(&database_id)?
        .ok_or_else(database_not_found)?;
    let mut properties = note.properties;
    for (key, value) in patch {
        let column = database.column(&key).ok_or_else(|| {
            AppError::validation("The property is not a column of this database.")
        })?;
        if !column.column_type.is_writable() {
            // Computed (created/last edited time) and unsupported columns: no
            // value can be set or cleared, so a leftover value stays untouched.
            return Err(AppError::validation(
                "This column is read-only and cannot be written.",
            ));
        }
        if value.is_null() {
            properties.remove(key.as_str());
        } else {
            let stored = validate_property_value(column, &value)?;
            properties.insert(key, stored);
        }
    }
    match databases.update_row_properties(
        &id,
        expected_version,
        &database_id,
        properties,
        now_millis(),
    )? {
        RowWriteOutcome::Updated(note) => Ok(*note),
        RowWriteOutcome::NotFound => Err(note_not_found()),
        RowWriteOutcome::VersionMismatch => Err(version_conflict()),
    }
}

pub fn move_row_to_database(
    repository: &dyn DatabaseRepository,
    note_id: &str,
    target_database_id: &str,
    expected_version: i64,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let target = DatabaseId::parse(target_database_id)?;
    validate_expected_version(expected_version)?;
    match repository.move_row(&id, expected_version, &target, now_millis())? {
        MoveRowOutcome::Moved(note) => Ok(*note),
        MoveRowOutcome::NotFound => Err(note_not_found()),
        MoveRowOutcome::VersionMismatch => Err(version_conflict()),
        MoveRowOutcome::DatabaseNotFound => Err(database_not_found()),
        MoveRowOutcome::IntoOwnDescendant => Err(AppError::validation(
            "A note cannot be moved into itself or into one of its descendants.",
        )),
    }
}

pub fn unlink_row(
    repository: &dyn DatabaseRepository,
    note_id: &str,
    expected_version: i64,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    validate_expected_version(expected_version)?;
    match repository.unlink_row(&id, expected_version, now_millis())? {
        UnlinkRowOutcome::Unlinked(note) => Ok(*note),
        UnlinkRowOutcome::NotFound => Err(note_not_found()),
        UnlinkRowOutcome::VersionMismatch => Err(version_conflict()),
        UnlinkRowOutcome::NotARow => Err(not_a_row()),
    }
}

/// Removes the database; its rows stay as ordinary pages under their host.
pub fn delete_database(
    repository: &dyn DatabaseRepository,
    database_id: &str,
) -> Result<(), AppError> {
    let id = DatabaseId::parse(database_id)?;
    if repository.delete(&id)? {
        Ok(())
    } else {
        Err(database_not_found())
    }
}

fn schema_conflict() -> AppError {
    AppError::conflict(
        "The database schema was changed elsewhere. Reload it before changing it again.",
    )
}

/// Applies one schema change under the optimistic `schema_version` guard.
fn change_schema(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    change: SchemaChange,
) -> Result<Database, AppError> {
    let id = DatabaseId::parse(database_id)?;
    validate_expected_version(expected_schema_version)?;
    match repository.change_schema(&id, expected_schema_version, change, now_millis())? {
        SchemaWriteOutcome::Updated(database) => Ok(*database),
        SchemaWriteOutcome::NotFound => Err(database_not_found()),
        SchemaWriteOutcome::VersionMismatch => Err(schema_conflict()),
    }
}

/// Adds a column with a server-generated id. `position` is its index (0 = first,
/// at most the current column count, checked against the stored schema); `None`
/// appends it. Its values are empty for old rows.
pub fn add_database_column(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    name: &str,
    column_type: &str,
    options: Option<&[String]>,
    option_colors: Option<&BTreeMap<String, String>>,
    position: Option<i64>,
) -> Result<Database, AppError> {
    let new_column = NewColumn::parse(name, column_type, options, option_colors)?;
    let position = position
        .map(|position| {
            usize::try_from(position)
                .map_err(|_| AppError::validation("The column position is out of range."))
        })
        .transpose()?;
    change_schema(
        repository,
        database_id,
        expected_schema_version,
        SchemaChange::AddColumn {
            id: ColumnId::generate(),
            column: new_column,
            position,
        },
    )
}

pub fn rename_database_column(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_id: &str,
    name: &str,
) -> Result<Database, AppError> {
    let change = SchemaChange::RenameColumn {
        column_id: ColumnId::parse(column_id)?,
        name: parse_column_name(name)?,
    };
    change_schema(repository, database_id, expected_schema_version, change)
}

/// Any type to any type. Existing values are kept raw and reported when they do not fit.
pub fn change_database_column_type(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_id: &str,
    column_type: &str,
    options: Option<&[String]>,
    option_colors: Option<&BTreeMap<String, String>>,
) -> Result<Database, AppError> {
    let (column_type, options) = parse_type_and_options(column_type, options, option_colors)?;
    let change = SchemaChange::ChangeColumnType {
        column_id: ColumnId::parse(column_id)?,
        column_type,
        options,
    };
    change_schema(repository, database_id, expected_schema_version, change)
}

/// Replaces the option list of a select column. Removed options do not delete values.
/// `option_colors` maps option names to colors; an option it does not name keeps
/// its current color (`default` when new).
pub fn update_database_column_options(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_id: &str,
    options: &[String],
    option_colors: Option<&BTreeMap<String, String>>,
) -> Result<Database, AppError> {
    let change = SchemaChange::ReplaceSelectOptions {
        column_id: ColumnId::parse(column_id)?,
        options: parse_select_options(options, option_colors)?,
    };
    change_schema(repository, database_id, expected_schema_version, change)
}

/// Renames one option of a select column (keeping its color) and, in the same
/// transaction, gives every row that held the old name the new one.
pub fn rename_database_select_option(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_id: &str,
    name: &str,
    new_name: &str,
) -> Result<Database, AppError> {
    let change = SchemaChange::RenameSelectOption {
        column_id: ColumnId::parse(column_id)?,
        from: name.to_owned(),
        to: parse_select_option_name(new_name)?,
    };
    change_schema(repository, database_id, expected_schema_version, change)
}

/// Removes the column from the schema. Row values stay in `properties`, untouched.
pub fn delete_database_column(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_id: &str,
) -> Result<Database, AppError> {
    let change = SchemaChange::DeleteColumn {
        column_id: ColumnId::parse(column_id)?,
    };
    change_schema(repository, database_id, expected_schema_version, change)
}

pub fn reorder_database_columns(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    column_ids: &[String],
) -> Result<Database, AppError> {
    let column_ids = column_ids
        .iter()
        .map(|id| ColumnId::parse(id))
        .collect::<Result<Vec<_>, _>>()?;
    let change = SchemaChange::ReorderColumns { column_ids };
    change_schema(repository, database_id, expected_schema_version, change)
}

pub fn rename_database(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_schema_version: i64,
    name: &str,
) -> Result<Database, AppError> {
    let change = SchemaChange::RenameDatabase(parse_database_name(name)?);
    change_schema(repository, database_id, expected_schema_version, change)
}

/// A view sort as received from the caller: `key` is a column id, `title` or
/// `createdAt`; `direction` is `ascending` or `descending`.
pub struct SortRequest<'a> {
    pub key: &'a str,
    pub direction: &'a str,
}

/// Replaces the table view (hidden columns and sort) under the optimistic
/// `view_version` guard. It never changes the schema or any row value.
pub fn update_database_view(
    repository: &dyn DatabaseRepository,
    database_id: &str,
    expected_view_version: i64,
    hidden_column_ids: &[String],
    sort: Option<SortRequest<'_>>,
    column_widths: &[(&str, i64)],
) -> Result<Database, AppError> {
    let id = DatabaseId::parse(database_id)?;
    validate_expected_version(expected_view_version)?;
    let view = parse_view(
        hidden_column_ids,
        sort.map(|sort| (sort.key, sort.direction)),
    )?
    .with_column_widths(parse_column_widths(column_widths)?);
    match repository.update_view(&id, expected_view_version, view)? {
        ViewWriteOutcome::Updated(database) => Ok(*database),
        ViewWriteOutcome::NotFound => Err(database_not_found()),
        ViewWriteOutcome::VersionMismatch => Err(AppError::conflict(
            "The database view was changed elsewhere. Reload it before changing it again.",
        )),
    }
}

/// Renames a database row. Only the title is written (never the content), with
/// the rename propagation of a note title change (contract §9.4).
pub fn rename_database_row(
    repository: &dyn DatabaseRepository,
    note_id: &str,
    title: &str,
    expected_version: i64,
) -> Result<Note, AppError> {
    let id = NoteId::parse(note_id)?;
    let title = NoteTitle::parse(title)?;
    validate_expected_version(expected_version)?;
    match repository.rename_row(&id, &title, expected_version, now_millis())? {
        RenameRowOutcome::Renamed(note) => Ok(*note),
        RenameRowOutcome::NotFound => Err(note_not_found()),
        RenameRowOutcome::VersionMismatch => Err(version_conflict()),
        RenameRowOutcome::NotARow => Err(not_a_row()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::databases::adapters::sqlite::SqliteDatabaseRepository;
    use crate::features::databases::domain::{
        DatabaseView, MAX_ROWS_PER_ACTION, MAX_TABLE_IMPORT_ROWS,
    };
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::service::{CreateNoteInput, create_note, delete_note, get_note};
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database as Storage;
    use serde_json::json;
    use std::sync::Arc;

    struct Fixture {
        storage: Arc<Storage>,
        notes: SqliteNoteRepository,
        databases: SqliteDatabaseRepository,
    }

    impl Fixture {
        fn new() -> Self {
            let storage = Arc::new(Storage::open_in_memory().expect("db"));
            Self {
                notes: SqliteNoteRepository::new(storage.clone()),
                databases: SqliteDatabaseRepository::new(storage.clone()),
                storage,
            }
        }

        fn note(&self, title: &str) -> Note {
            create_note(
                &self.notes,
                CreateNoteInput {
                    title: Some(title),
                    content: None,
                    group_id: None,
                    parent_id: None,
                },
            )
            .expect("note")
        }

        fn database(&self, host: &Note, columns: Vec<ColumnDefinition>) -> Database {
            create_database(&self.databases, host.id.as_str(), "Tasks", columns).expect("database")
        }

        fn row(&self, database: &Database, title: &str) -> Note {
            create_database_row(&self.databases, database.id.as_str(), Some(title), None)
                .expect("row")
        }

        fn stored(&self, note: &Note) -> Note {
            get_note(&self.notes, note.id.as_str()).expect("stored")
        }

        /// Makes `child` an ordinary page under `parent` (no public command yet).
        fn nest(&self, child: &Note, parent: &Note) {
            self.storage
                .with_connection(|conn| {
                    conn.execute(
                        "UPDATE notes SET parent_id = ?2 WHERE id = ?1",
                        rusqlite::params![child.id.as_str(), parent.id.as_str()],
                    )?;
                    Ok(())
                })
                .expect("nest");
        }
    }

    fn column(name: &str, column_type: &str, options: Option<Vec<String>>) -> ColumnDefinition {
        ColumnDefinition {
            name: name.into(),
            column_type: column_type.into(),
            options,
            option_colors: None,
        }
    }

    fn patch(value: Value) -> Map<String, Value> {
        value.as_object().expect("object").clone()
    }

    fn column_id(database: &Database, name: &str) -> String {
        database
            .columns
            .iter()
            .find(|column| column.name.as_str() == name)
            .expect("column")
            .id
            .as_str()
            .to_owned()
    }

    fn standard_database(fixture: &Fixture, host: &Note) -> Database {
        fixture.database(
            host,
            vec![
                column("Status", "select", Some(vec!["Todo".into(), "Done".into()])),
                column("Estimate", "number", None),
                column("Done", "checkbox", None),
                column("Due", "date", None),
                column("Notes", "text", None),
            ],
        )
    }

    fn code<T: std::fmt::Debug>(result: Result<T, AppError>) -> ErrorCode {
        result.expect_err("expected an error").code
    }

    #[test]
    fn create_database_validates_name_columns_and_options() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let bad = |name: &str, columns: Vec<ColumnDefinition>| {
            create_database(&fixture.databases, host.id.as_str(), name, columns)
                .expect_err("invalid")
                .code
        };
        assert_eq!(bad("", vec![]), ErrorCode::ValidationFailed);
        assert_eq!(bad(&"n".repeat(81), vec![]), ErrorCode::ValidationFailed);
        assert_eq!(
            bad("Db", vec![column("A", "formula", None)]),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            bad("Db", vec![column("A", "text", Some(vec!["x".into()]))]),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            bad(
                "Db",
                vec![column("A", "select", Some(vec!["x".into(), "x".into()]))]
            ),
            ErrorCode::ValidationFailed
        );
        let too_many: Vec<ColumnDefinition> = (0..=50)
            .map(|index| column(&format!("c{index}"), "text", None))
            .collect();
        assert_eq!(bad("Db", too_many), ErrorCode::ValidationFailed);
        let missing_host = create_database(
            &fixture.databases,
            NoteId::generate().as_str(),
            "Db",
            vec![],
        )
        .expect_err("missing host")
        .code;
        assert_eq!(missing_host, ErrorCode::NotFound);
    }

    #[test]
    fn a_host_can_hold_at_most_twenty_databases() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        for _ in 0..MAX_DATABASES_PER_HOST {
            fixture.database(&host, vec![]);
        }
        let error = create_database(&fixture.databases, host.id.as_str(), "Extra", vec![])
            .expect_err("limit");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }

    #[test]
    fn rows_are_children_of_the_host_and_members_of_the_database() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Write spec");
        assert_eq!(row.parent_id.as_ref(), Some(&host.id));
        assert_eq!(row.database_id.as_ref(), Some(&database.id));
        assert_eq!(row.properties, Map::new());
    }

    #[test]
    fn property_values_are_validated_per_column_type() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Task");
        let status = column_id(&database, "Status");
        let estimate = column_id(&database, "Estimate");
        let done = column_id(&database, "Done");
        let due = column_id(&database, "Due");
        let notes = column_id(&database, "Notes");
        let write = |value: Value| {
            update_row_properties(
                &fixture.notes,
                &fixture.databases,
                row.id.as_str(),
                patch(value),
                1,
            )
        };
        assert!(write(json!({ status.clone(): "Done", estimate.clone(): 3.5 })).is_ok());
        let row = fixture.stored(&row);
        assert_eq!(row.version, 2);
        assert!(
            update_row_properties(
                &fixture.notes,
                &fixture.databases,
                row.id.as_str(),
                patch(
                    json!({ done.clone(): true, due.clone(): "2024-02-29", notes.clone(): "hi" })
                ),
                2
            )
            .is_ok()
        );
        let row = fixture.stored(&row);
        let stale = update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "x" })),
            1,
        );
        assert_eq!(code(stale), ErrorCode::Conflict);
        let check = |value: Value, expected: ErrorCode| {
            let result = update_row_properties(
                &fixture.notes,
                &fixture.databases,
                row.id.as_str(),
                patch(value),
                row.version,
            );
            assert_eq!(code(result), expected);
        };
        check(
            json!({ status.clone(): "Other" }),
            ErrorCode::ValidationFailed,
        );
        check(
            json!({ estimate.clone(): "3" }),
            ErrorCode::ValidationFailed,
        );
        check(json!({ done.clone(): "yes" }), ErrorCode::ValidationFailed);
        check(
            json!({ due.clone(): "2023-02-29" }),
            ErrorCode::ValidationFailed,
        );
        check(
            json!({ notes.clone(): "x".repeat(1001) }),
            ErrorCode::ValidationFailed,
        );
        check(
            json!({ "unknown-column": "x" }),
            ErrorCode::ValidationFailed,
        );
    }

    #[test]
    fn null_clears_a_value_and_unknown_stored_keys_are_preserved() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Task");
        let notes = column_id(&database, "Notes");
        let done = column_id(&database, "Done");
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "a", done.clone(): true })),
            1,
        )
        .expect("set");
        // A key of a column that no longer exists is kept as stored data.
        fixture.storage.with_connection(|conn| {
            conn.execute(
                "UPDATE notes SET properties = json_set(properties, '$.\"legacy-column\"', 'kept') WHERE id = ?1",
                rusqlite::params![row.id.as_str()],
            )?;
            Ok(())
        }).expect("legacy key");
        let version = fixture.stored(&row).version;
        let updated = update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): null })),
            version,
        )
        .expect("clear");
        assert!(!updated.properties.contains_key(&notes));
        assert_eq!(updated.properties.get(&done), Some(&json!(true)));
        assert_eq!(
            updated.properties.get("legacy-column"),
            Some(&json!("kept"))
        );
    }

    #[test]
    fn move_keeps_properties_and_reparents_ordinary_children_to_old_parent() {
        let fixture = Fixture::new();
        let old_host = fixture.note("Old host");
        let new_host = fixture.note("New host");
        let source = standard_database(&fixture, &old_host);
        let target = standard_database(&fixture, &new_host);
        let row = fixture.row(&source, "Task");
        let notes = column_id(&source, "Notes");
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "kept" })),
            1,
        )
        .expect("set");
        let child = fixture.note("Ordinary child");
        fixture.nest(&child, &row);
        let row = fixture.stored(&row);

        let moved = move_row_to_database(
            &fixture.databases,
            row.id.as_str(),
            target.id.as_str(),
            row.version,
        )
        .expect("move");
        assert_eq!(moved.parent_id.as_ref(), Some(&new_host.id));
        assert_eq!(moved.database_id.as_ref(), Some(&target.id));
        assert_eq!(moved.version, row.version + 1);
        assert_eq!(moved.properties.get(&notes), Some(&json!("kept")));
        assert_eq!(
            fixture.stored(&child).parent_id.as_ref(),
            Some(&old_host.id)
        );
    }

    #[test]
    fn move_is_forbidden_into_own_descendant_or_itself() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let source = fixture.database(&host, vec![]);
        let row = fixture.row(&source, "Task");
        // A database hosted by the row itself: moving the row there would be a cycle.
        let own = fixture.database(&row, vec![]);
        let row = fixture.stored(&row);
        assert_eq!(
            code(move_row_to_database(
                &fixture.databases,
                row.id.as_str(),
                own.id.as_str(),
                row.version
            )),
            ErrorCode::ValidationFailed
        );
        // A database hosted by an ordinary descendant of the row.
        let descendant = fixture.note("Descendant");
        fixture.nest(&descendant, &row);
        let nested = fixture.database(&descendant, vec![]);
        assert_eq!(
            code(move_row_to_database(
                &fixture.databases,
                row.id.as_str(),
                nested.id.as_str(),
                row.version
            )),
            ErrorCode::ValidationFailed
        );
        // Nothing moved.
        assert_eq!(fixture.stored(&row).version, row.version);
    }

    #[test]
    fn database_rows_hosted_by_a_moved_row_stay_under_it() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let source = fixture.database(&host, vec![]);
        let target_host = fixture.note("Target host");
        let target = fixture.database(&target_host, vec![]);
        let row = fixture.row(&source, "Parent row");
        let inner = fixture.database(&row, vec![]);
        let inner_row = fixture.row(&inner, "Inner row");
        let row = fixture.stored(&row);
        move_row_to_database(
            &fixture.databases,
            row.id.as_str(),
            target.id.as_str(),
            row.version,
        )
        .expect("move");
        assert_eq!(fixture.stored(&inner_row).parent_id.as_ref(), Some(&row.id));
    }

    #[test]
    fn unlink_leaves_a_page_under_host_with_properties_and_reparents_ordinary_children() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Task");
        let child = fixture.note("Child");
        fixture.nest(&child, &row);
        let notes = column_id(&database, "Notes");
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "kept" })),
            1,
        )
        .expect("set");
        let row = fixture.stored(&row);
        let unlinked =
            unlink_row(&fixture.databases, row.id.as_str(), row.version).expect("unlink");
        assert_eq!(unlinked.database_id, None);
        assert_eq!(unlinked.parent_id.as_ref(), Some(&host.id));
        assert_eq!(unlinked.properties.get(&notes), Some(&json!("kept")));
        assert_eq!(fixture.stored(&child).parent_id.as_ref(), Some(&host.id));
        assert_eq!(
            code(
                unlink_row(&fixture.databases, row.id.as_str(), unlinked.version)
                    .map(|_| row.clone())
            ),
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn deleting_a_database_leaves_its_rows_as_pages() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Task");
        let notes = column_id(&database, "Notes");
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "kept" })),
            1,
        )
        .expect("set");
        delete_database(&fixture.databases, database.id.as_str()).expect("delete");
        let page = fixture.stored(&row);
        assert_eq!(page.database_id, None);
        assert_eq!(page.parent_id.as_ref(), Some(&host.id));
        assert_eq!(page.properties.get(&notes), Some(&json!("kept")));
        assert_eq!(
            delete_database(&fixture.databases, database.id.as_str())
                .expect_err("gone")
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn deleting_the_host_cascades_to_rows_and_databases() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Task");
        delete_note(&fixture.notes, host.id.as_str()).expect("delete host");
        assert!(get_note(&fixture.notes, row.id.as_str()).is_err());
        assert!(get_database(&fixture.databases, database.id.as_str()).is_err());
    }

    #[test]
    fn list_databases_spans_every_host_with_host_title_and_column_count() {
        let fixture = Fixture::new();
        let first_host = fixture.note("Projects");
        let second_host = fixture.note("Clients");
        let empty_host = fixture.note("Empty");
        let beta = create_database(&fixture.databases, first_host.id.as_str(), "beta", vec![])
            .expect("beta");
        let alpha = create_database(
            &fixture.databases,
            second_host.id.as_str(),
            "Alpha",
            vec![column("Due", "date", None), column("Notes", "text", None)],
        )
        .expect("alpha");
        let listed = list_databases(&fixture.databases).expect("list");
        let ids: Vec<&str> = listed.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(ids, vec![alpha.id.as_str(), beta.id.as_str()]);
        assert_eq!(listed[0].host_title, "Clients");
        assert_eq!(listed[0].host_note_id.as_str(), second_host.id.as_str());
        assert_eq!(listed[0].column_count, 2);
        assert_eq!(listed[1].host_title, "Projects");
        assert_eq!(listed[1].column_count, 0);
        assert_eq!(listed[1].schema_version, beta.schema_version);
        assert!(
            listed
                .iter()
                .all(|item| item.host_note_id.as_str() != empty_host.id.as_str())
        );
    }

    #[test]
    fn list_databases_is_empty_without_databases() {
        let fixture = Fixture::new();
        fixture.note("No databases here");
        assert!(list_databases(&fixture.databases).expect("list").is_empty());
    }

    #[test]
    fn list_rows_returns_the_database_and_its_rows() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        fixture.row(&database, "One");
        fixture.row(&database, "Two");
        let snapshot = list_database_rows(&fixture.databases, database.id.as_str()).expect("rows");
        assert_eq!(snapshot.database.columns.len(), 5);
        assert_eq!(snapshot.rows.len(), 2);
    }

    fn raw_properties(fixture: &Fixture, note: &Note) -> Map<String, Value> {
        let raw: String = fixture
            .storage
            .with_connection(|conn| {
                Ok(conn.query_row(
                    "SELECT properties FROM notes WHERE id = ?1",
                    rusqlite::params![note.id.as_str()],
                    |row| row.get(0),
                )?)
            })
            .expect("raw properties");
        serde_json::from_str(&raw).expect("object")
    }

    fn invalid_ids_of(fixture: &Fixture, database: &Database, row: &Note) -> Vec<String> {
        list_database_rows(&fixture.databases, database.id.as_str())
            .expect("rows")
            .rows
            .into_iter()
            .find(|candidate| candidate.note.id == row.id)
            .expect("row listed")
            .invalid_column_ids
    }

    fn set_property(fixture: &Fixture, row: &Note, value: Value) -> Result<Note, AppError> {
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(value),
            fixture.stored(row).version,
        )
    }

    #[test]
    fn every_schema_mutation_bumps_the_version_once() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        assert_eq!(database.schema_version, 1);
        let notes = column_id(&database, "Notes");
        let status = column_id(&database, "Status");
        let due = column_id(&database, "Due");

        let added = add_database_column(
            &fixture.databases,
            &id,
            1,
            "Priority",
            "text",
            None,
            None,
            None,
        )
        .expect("add");
        assert_eq!((added.schema_version, added.columns.len()), (2, 6));
        assert_eq!(
            added.columns.last().expect("last").name.as_str(),
            "Priority"
        );

        let renamed = rename_database_column(&fixture.databases, &id, 2, &notes, "Memo")
            .expect("rename column");
        assert_eq!(renamed.schema_version, 3);
        assert_eq!(
            renamed.column(&notes).expect("column").name.as_str(),
            "Memo"
        );

        let retyped =
            change_database_column_type(&fixture.databases, &id, 3, &notes, "number", None, None)
                .expect("type");
        assert_eq!(retyped.schema_version, 4);
        assert_eq!(
            retyped.column(&notes).expect("column").column_type.as_str(),
            "number"
        );

        let options = update_database_column_options(
            &fixture.databases,
            &id,
            4,
            &status,
            &["Todo".into(), "Doing".into()],
            None,
        )
        .expect("options");
        assert_eq!(options.schema_version, 5);
        assert_eq!(
            options
                .column(&status)
                .expect("column")
                .options
                .iter()
                .map(|option| option.name.as_str())
                .collect::<Vec<_>>(),
            vec!["Todo", "Doing"]
        );

        let mut reversed: Vec<String> = options
            .columns
            .iter()
            .map(|column| column.id.as_str().to_owned())
            .collect();
        reversed.reverse();
        let reordered =
            reorder_database_columns(&fixture.databases, &id, 5, &reversed).expect("reorder");
        assert_eq!(reordered.schema_version, 6);
        assert_eq!(
            reordered.columns.first().expect("first").name.as_str(),
            "Priority"
        );

        let deleted =
            delete_database_column(&fixture.databases, &id, 6, &due).expect("delete column");
        assert_eq!((deleted.schema_version, deleted.columns.len()), (7, 5));
        assert!(deleted.column(&due).is_none());

        let renamed_db = rename_database(&fixture.databases, &id, 7, "Work").expect("rename db");
        assert_eq!(
            (renamed_db.schema_version, renamed_db.name.as_str()),
            (8, "Work")
        );
        let stored = get_database(&fixture.databases, &id).expect("stored");
        assert_eq!(stored.schema_version, 8);
    }

    #[test]
    fn a_stale_schema_version_is_a_conflict_and_changes_nothing() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let status = column_id(&database, "Status");
        rename_database_column(&fixture.databases, &id, 1, &status, "Phase").expect("first");

        let stale = [
            rename_database(&fixture.databases, &id, 1, "Other").expect_err("stale"),
            delete_database_column(&fixture.databases, &id, 1, &status).expect_err("stale"),
            add_database_column(&fixture.databases, &id, 1, "Late", "text", None, None, None)
                .expect_err("stale"),
            reorder_database_columns(&fixture.databases, &id, 1, &[]).expect_err("stale"),
        ];
        for error in stale {
            assert_eq!(error.code, ErrorCode::Conflict);
        }
        let current = get_database(&fixture.databases, &id).expect("current");
        assert_eq!(current.schema_version, 2);
        assert_eq!(current.name.as_str(), "Tasks");
        assert_eq!(current.columns.len(), 5);
        assert_eq!(
            current.column(&status).expect("kept").name.as_str(),
            "Phase"
        );
    }

    #[test]
    fn schema_version_must_be_positive_and_the_database_must_exist() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        assert_eq!(
            rename_database(&fixture.databases, database.id.as_str(), 0, "X")
                .expect_err("invalid")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            rename_database(&fixture.databases, DatabaseId::generate().as_str(), 1, "X")
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn schema_changes_validate_names_types_options_and_ids() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let status = column_id(&database, "Status");
        let estimate = column_id(&database, "Estimate");
        let missing = ColumnId::generate().as_str().to_owned();
        let code = |result: Result<Database, AppError>| result.expect_err("error").code;

        assert_eq!(
            code(add_database_column(
                &fixture.databases,
                &id,
                1,
                "  ",
                "text",
                None,
                None,
                None
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(add_database_column(
                &fixture.databases,
                &id,
                1,
                "Bad",
                "formula",
                None,
                None,
                None
            )),
            ErrorCode::ValidationFailed
        );
        for bad_position in [-1, 6] {
            assert_eq!(
                code(add_database_column(
                    &fixture.databases,
                    &id,
                    1,
                    "Out of range",
                    "text",
                    None,
                    None,
                    Some(bad_position)
                )),
                ErrorCode::ValidationFailed
            );
        }
        assert_eq!(
            code(rename_database_column(
                &fixture.databases,
                &id,
                1,
                "not-a-uuid",
                "X"
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(rename_database_column(
                &fixture.databases,
                &id,
                1,
                &missing,
                "X"
            )),
            ErrorCode::NotFound
        );
        assert_eq!(
            code(rename_database(&fixture.databases, &id, 1, &"n".repeat(81))),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(update_database_column_options(
                &fixture.databases,
                &id,
                1,
                &estimate,
                &["a".into()],
                None
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(update_database_column_options(
                &fixture.databases,
                &id,
                1,
                &status,
                &["a".into(), " a ".into()],
                None
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(change_database_column_type(
                &fixture.databases,
                &id,
                1,
                &estimate,
                "text",
                Some(&["x".into()]),
                None
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            get_database(&fixture.databases, &id)
                .expect("db")
                .schema_version,
            1
        );
    }

    #[test]
    fn column_count_is_capped_at_fifty_and_failed_adds_do_not_bump() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let mut version = 1;
        for index in 0..45 {
            let added = add_database_column(
                &fixture.databases,
                &id,
                version,
                &format!("c{index}"),
                "text",
                None,
                None,
                None,
            )
            .expect("add");
            version = added.schema_version;
        }
        assert_eq!(version, 46);
        let over = add_database_column(
            &fixture.databases,
            &id,
            version,
            "Extra",
            "text",
            None,
            None,
            None,
        );
        assert_eq!(over.expect_err("limit").code, ErrorCode::ValidationFailed);
        let stored = get_database(&fixture.databases, &id).expect("db");
        assert_eq!((stored.columns.len(), stored.schema_version), (50, 46));
    }

    #[test]
    fn reorder_requires_an_exact_permutation() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let ids: Vec<String> = database
            .columns
            .iter()
            .map(|column| column.id.as_str().to_owned())
            .collect();

        let mut short = ids.clone();
        short.pop();
        let mut duplicate = ids.clone();
        duplicate[1] = duplicate[0].clone();
        let mut unknown = ids.clone();
        unknown[0] = ColumnId::generate().as_str().to_owned();
        let mut malformed = ids.clone();
        malformed[0] = "not-a-uuid".into();
        for invalid in [short, duplicate, unknown, malformed, Vec::new()] {
            assert_eq!(
                reorder_database_columns(&fixture.databases, &id, 1, &invalid)
                    .expect_err("not a permutation")
                    .code,
                ErrorCode::ValidationFailed
            );
        }

        let mut reversed = ids.clone();
        reversed.reverse();
        let reordered =
            reorder_database_columns(&fixture.databases, &id, 1, &reversed).expect("permutation");
        let order: Vec<String> = reordered
            .columns
            .iter()
            .map(|column| column.id.as_str().to_owned())
            .collect();
        assert_eq!(order, reversed);
    }

    #[test]
    fn type_change_keeps_the_raw_value_and_reports_it_until_it_fits_again() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let row = fixture.row(&database, "Task");
        set_property(&fixture, &row, json!({ notes.clone(): "hello" })).expect("set");
        let row = fixture.stored(&row);
        assert!(
            invalid_ids_of(
                &fixture,
                &get_database(&fixture.databases, &id).expect("db"),
                &row
            )
            .is_empty()
        );

        let to_number =
            change_database_column_type(&fixture.databases, &id, 1, &notes, "number", None, None)
                .expect("type change is never refused");
        assert_eq!(
            invalid_ids_of(&fixture, &to_number, &row),
            vec![notes.clone()]
        );
        assert_eq!(
            raw_properties(&fixture, &row).get(&notes),
            Some(&json!("hello"))
        );

        let back =
            change_database_column_type(&fixture.databases, &id, 2, &notes, "text", None, None)
                .expect("back to text");
        assert!(invalid_ids_of(&fixture, &back, &row).is_empty());
        assert_eq!(
            raw_properties(&fixture, &row).get(&notes),
            Some(&json!("hello"))
        );
    }

    #[test]
    fn switching_to_select_never_refuses_and_marks_values_outside_the_options() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let row = fixture.row(&database, "Task");
        set_property(&fixture, &row, json!({ notes.clone(): "free text" })).expect("set");
        let row = fixture.stored(&row);
        let as_select = change_database_column_type(
            &fixture.databases,
            &id,
            1,
            &notes,
            "select",
            Some(&["A".into()]),
            None,
        )
        .expect("never refused");
        assert_eq!(
            invalid_ids_of(&fixture, &as_select, &row),
            vec![notes.clone()]
        );
        assert_eq!(
            raw_properties(&fixture, &row).get(&notes),
            Some(&json!("free text"))
        );
    }

    #[test]
    fn renaming_a_column_never_touches_its_values() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let row = fixture.row(&database, "Task");
        set_property(&fixture, &row, json!({ notes.clone(): "kept" })).expect("set");
        let row = fixture.stored(&row);
        rename_database_column(&fixture.databases, &id, 1, &notes, "Memo").expect("rename");
        assert_eq!(
            raw_properties(&fixture, &row).get(&notes),
            Some(&json!("kept"))
        );
        assert!(
            invalid_ids_of(
                &fixture,
                &get_database(&fixture.databases, &id).expect("db"),
                &row
            )
            .is_empty()
        );
    }

    #[test]
    fn deleted_column_values_stay_in_properties_and_unknown_keys_are_preserved() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let done = column_id(&database, "Done");
        let row = fixture.row(&database, "Task");
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ notes.clone(): "kept", done.clone(): true })),
            1,
        )
        .expect("set");
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "UPDATE notes SET properties = json_set(properties, '$.\"legacy-column\"', 'legacy') WHERE id = ?1",
                    rusqlite::params![row.id.as_str()],
                )?;
                Ok(())
            })
            .expect("legacy key");
        let before = raw_properties(&fixture, &row);

        let deleted = delete_database_column(&fixture.databases, &id, 1, &notes).expect("delete");
        assert!(deleted.column(&notes).is_none());
        let after_delete = raw_properties(&fixture, &row);
        assert_eq!(after_delete, before);
        assert!(invalid_ids_of(&fixture, &deleted, &row).is_empty());

        let current = fixture.stored(&row);
        update_row_properties(
            &fixture.notes,
            &fixture.databases,
            row.id.as_str(),
            patch(json!({ done.clone(): false })),
            current.version,
        )
        .expect("patch another column");
        let after_patch = raw_properties(&fixture, &row);
        assert_eq!(after_patch.get(&notes), Some(&json!("kept")));
        assert_eq!(after_patch.get("legacy-column"), Some(&json!("legacy")));
        assert_eq!(after_patch.get(&done), Some(&json!(false)));
    }

    #[test]
    fn removing_a_select_option_marks_rows_invalid_without_deleting_data() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let status = column_id(&database, "Status");
        let row = fixture.row(&database, "Task");
        set_property(&fixture, &row, json!({ status.clone(): "Done" })).expect("set");
        let row = fixture.stored(&row);

        let removed = update_database_column_options(
            &fixture.databases,
            &id,
            1,
            &status,
            &["Todo".into()],
            None,
        )
        .expect("remove option");
        assert_eq!(
            invalid_ids_of(&fixture, &removed, &row),
            vec![status.clone()]
        );
        assert_eq!(
            raw_properties(&fixture, &row).get(&status),
            Some(&json!("Done"))
        );
        assert_eq!(
            set_property(&fixture, &row, json!({ status.clone(): "Done" }))
                .expect_err("removed option cannot be written")
                .code,
            ErrorCode::ValidationFailed
        );

        let restored = update_database_column_options(
            &fixture.databases,
            &id,
            2,
            &status,
            &["Todo".into(), "Done".into()],
            None,
        )
        .expect("restore option");
        assert!(invalid_ids_of(&fixture, &restored, &row).is_empty());
    }

    fn stored_schema(fixture: &Fixture, database: &Database) -> Value {
        let raw: String = fixture
            .storage
            .with_connection(|conn| {
                Ok(conn.query_row(
                    "SELECT schema FROM databases WHERE id = ?1",
                    rusqlite::params![database.id.as_str()],
                    |row| row.get(0),
                )?)
            })
            .expect("raw schema");
        serde_json::from_str(&raw).expect("schema json")
    }

    fn colors_of(database: &Database, column: &str) -> Vec<(String, &'static str)> {
        database
            .column(column)
            .expect("column")
            .options
            .iter()
            .map(|option| (option.name.clone(), option.color.as_str()))
            .collect()
    }

    #[test]
    fn new_select_columns_store_the_option_colors_sent() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let colors = BTreeMap::from([
            ("Low".to_owned(), "gray".to_owned()),
            ("High".to_owned(), "orange".to_owned()),
        ]);
        let added = add_database_column(
            &fixture.databases,
            &id,
            1,
            "Priority",
            "select",
            Some(&["Low".into(), "High".into()]),
            Some(&colors),
            None,
        )
        .expect("add");
        let priority = column_id(&added, "Priority");
        assert_eq!(
            colors_of(&added, &priority),
            vec![("Low".into(), "gray"), ("High".into(), "orange")]
        );
        let notes = column_id(&added, "Notes");
        let retyped = BTreeMap::from([("Open".to_owned(), "blue".to_owned())]);
        let changed = change_database_column_type(
            &fixture.databases,
            &id,
            2,
            &notes,
            "select",
            Some(&["Open".into(), "Closed".into()]),
            Some(&retyped),
        )
        .expect("change");
        assert_eq!(
            colors_of(&changed, &notes),
            vec![("Open".into(), "blue"), ("Closed".into(), "default")]
        );
        let refused = add_database_column(
            &fixture.databases,
            &id,
            3,
            "Plain",
            "text",
            None,
            Some(&colors),
            None,
        );
        assert_eq!(code(refused).as_str(), "validation_failed");
    }

    #[test]
    fn option_colors_persist_beside_the_names_and_name_only_updates_keep_them() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let status = column_id(&database, "Status");
        let colors = BTreeMap::from([("Done".to_owned(), "green".to_owned())]);
        let colored = update_database_column_options(
            &fixture.databases,
            &id,
            1,
            &status,
            &["Todo".into(), "Done".into()],
            Some(&colors),
        )
        .expect("colors");
        assert_eq!(
            colors_of(&colored, &status),
            vec![("Todo".into(), "default"), ("Done".into(), "green")]
        );
        let schema = stored_schema(&fixture, &colored);
        let stored_status = schema
            .as_array()
            .expect("columns")
            .iter()
            .find(|column| column["id"] == json!(status))
            .expect("status");
        assert_eq!(stored_status["options"], json!(["Todo", "Done"]));
        assert_eq!(stored_status["optionColors"], json!({ "Done": "green" }));

        let legacy = update_database_column_options(
            &fixture.databases,
            &id,
            2,
            &status,
            &["Done".into(), "Todo".into(), "Later".into()],
            None,
        )
        .expect("legacy names");
        assert_eq!(
            colors_of(&legacy, &status),
            vec![
                ("Done".into(), "green"),
                ("Todo".into(), "default"),
                ("Later".into(), "default")
            ]
        );
        let unknown = BTreeMap::from([("Done".to_owned(), "brown".to_owned())]);
        assert_eq!(
            code(update_database_column_options(
                &fixture.databases,
                &id,
                3,
                &status,
                &["Done".into()],
                Some(&unknown),
            )),
            ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn a_schema_written_before_colors_reads_every_option_as_default() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let status = column_id(&database, "Status");
        let legacy = json!([{ "id": status, "name": "Status", "type": "select",
            "options": ["Todo", "Done"] }]);
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "UPDATE databases SET schema = ?2 WHERE id = ?1",
                    rusqlite::params![database.id.as_str(), legacy.to_string()],
                )?;
                Ok(())
            })
            .expect("legacy schema");
        let read = get_database(&fixture.databases, database.id.as_str()).expect("read");
        assert_eq!(
            colors_of(&read, &status),
            vec![("Todo".into(), "default"), ("Done".into(), "default")]
        );
    }

    #[test]
    fn renaming_a_select_option_renames_the_values_of_its_rows_in_one_write() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let status = column_id(&database, "Status");
        let colors = BTreeMap::from([("Done".to_owned(), "green".to_owned())]);
        update_database_column_options(
            &fixture.databases,
            &id,
            1,
            &status,
            &["Todo".into(), "Done".into()],
            Some(&colors),
        )
        .expect("colors");
        let done_row = fixture.row(&database, "Shipped task");
        let todo_row = fixture.row(&database, "Open task");
        let empty_row = fixture.row(&database, "Empty task");
        set_property(&fixture, &done_row, json!({ status.clone(): "Done" })).expect("done");
        set_property(&fixture, &todo_row, json!({ status.clone(): "Todo" })).expect("todo");
        let done_before = fixture.stored(&done_row);
        let todo_before = fixture.stored(&todo_row);

        let renamed = rename_database_select_option(
            &fixture.databases,
            &id,
            2,
            &status,
            "Done",
            "  Shipped ",
        )
        .expect("rename");
        assert_eq!(renamed.schema_version, 3);
        assert_eq!(
            colors_of(&renamed, &status),
            vec![("Todo".into(), "default"), ("Shipped".into(), "green")]
        );
        assert_eq!(
            raw_properties(&fixture, &done_row).get(&status),
            Some(&json!("Shipped"))
        );
        assert_eq!(fixture.stored(&done_row).version, done_before.version + 1);
        assert!(invalid_ids_of(&fixture, &renamed, &done_row).is_empty());
        assert_eq!(fixture.stored(&todo_row).version, todo_before.version);
        assert_eq!(
            raw_properties(&fixture, &todo_row).get(&status),
            Some(&json!("Todo"))
        );
        assert!(raw_properties(&fixture, &empty_row).get(&status).is_none());

        assert_eq!(
            code(rename_database_select_option(
                &fixture.databases,
                &id,
                3,
                &status,
                "Shipped",
                "Todo"
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(rename_database_select_option(
                &fixture.databases,
                &id,
                3,
                &status,
                "Missing",
                "Other"
            )),
            ErrorCode::NotFound
        );
        assert_eq!(
            code(rename_database_select_option(
                &fixture.databases,
                &id,
                3,
                &status,
                "Todo",
                "   "
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(rename_database_select_option(
                &fixture.databases,
                &id,
                2,
                &status,
                "Todo",
                "Later"
            )),
            ErrorCode::Conflict
        );
        assert_eq!(
            raw_properties(&fixture, &todo_row).get(&status),
            Some(&json!("Todo"))
        );
    }

    fn listed_titles(fixture: &Fixture, database: &Database) -> Vec<String> {
        list_database_rows(&fixture.databases, database.id.as_str())
            .expect("rows")
            .rows
            .into_iter()
            .map(|row| row.note.title)
            .collect()
    }

    /// Sets `created_at` so rows created in the same millisecond still have an order.
    fn set_created_at(fixture: &Fixture, note: &Note, created_at: i64) {
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "UPDATE notes SET created_at = ?2 WHERE id = ?1",
                    rusqlite::params![note.id.as_str(), created_at],
                )?;
                Ok(())
            })
            .expect("created_at");
    }

    #[test]
    fn rows_are_listed_in_creation_order_and_editing_never_moves_them() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let notes = column_id(&database, "Notes");
        let first = fixture.row(&database, "First");
        let second = fixture.row(&database, "Second");
        let third = fixture.row(&database, "Third");
        for (offset, row) in [&first, &second, &third].into_iter().enumerate() {
            set_created_at(&fixture, row, 1_000 + i64::try_from(offset).expect("small"));
        }
        assert_eq!(
            listed_titles(&fixture, &database),
            vec!["First", "Second", "Third"]
        );
        set_property(&fixture, &first, json!({ notes: "edited" })).expect("edit first");
        rename_database_row(&fixture.databases, second.id.as_str(), "Second, renamed", 1)
            .expect("rename second");
        assert_eq!(
            listed_titles(&fixture, &database),
            vec!["First", "Second, renamed", "Third"]
        );
    }

    #[test]
    fn add_column_inserts_at_the_requested_position() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let first = add_database_column(
            &fixture.databases,
            &id,
            1,
            "Link",
            "url",
            None,
            None,
            Some(0),
        )
        .expect("insert first");
        assert_eq!(first.columns[0].name.as_str(), "Link");
        let middle = add_database_column(
            &fixture.databases,
            &id,
            2,
            "Mail",
            "email",
            None,
            None,
            Some(3),
        )
        .expect("insert in the middle");
        assert_eq!(middle.columns[3].name.as_str(), "Mail");
        let last = add_database_column(
            &fixture.databases,
            &id,
            3,
            "Tel",
            "phone",
            None,
            None,
            Some(7),
        )
        .expect("insert at the end");
        assert_eq!(last.columns.last().expect("last").name.as_str(), "Tel");
        assert_eq!((last.columns.len(), last.schema_version), (8, 4));
    }

    #[test]
    fn url_email_and_phone_values_are_validated_and_switching_with_text_is_lossless() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = fixture.database(
            &host,
            vec![
                column("Link", "url", None),
                column("Mail", "email", None),
                column("Tel", "phone", None),
            ],
        );
        let id = database.id.as_str().to_owned();
        let link = column_id(&database, "Link");
        let mail = column_id(&database, "Mail");
        let tel = column_id(&database, "Tel");
        let row = fixture.row(&database, "Contact");
        for (key, bad) in [
            (&link, "example.com"),
            (&mail, "not-an-email"),
            (&tel, "call me"),
        ] {
            assert_eq!(
                code(set_property(&fixture, &row, json!({ key.clone(): bad }))),
                ErrorCode::ValidationFailed,
                "{bad}"
            );
        }
        set_property(
            &fixture,
            &row,
            json!({
                link.clone(): "https://example.com/a",
                mail.clone(): "me@example.com",
                tel.clone(): "+1 (555) 010-0000"
            }),
        )
        .expect("valid values");
        let row = fixture.stored(&row);

        let as_text =
            change_database_column_type(&fixture.databases, &id, 1, &link, "text", None, None)
                .expect("url to text");
        assert!(invalid_ids_of(&fixture, &as_text, &row).is_empty());
        set_property(&fixture, &row, json!({ link.clone(): "plain words" })).expect("text value");
        let row = fixture.stored(&row);
        let back =
            change_database_column_type(&fixture.databases, &id, 2, &link, "url", None, None)
                .expect("text to url");
        assert_eq!(invalid_ids_of(&fixture, &back, &row), vec![link.clone()]);
        assert_eq!(
            raw_properties(&fixture, &row).get(&link),
            Some(&json!("plain words"))
        );
    }

    #[test]
    fn computed_time_columns_are_read_only_and_ignore_leftover_values() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let row = fixture.row(&database, "Task");
        set_property(&fixture, &row, json!({ notes.clone(): "kept" })).expect("set");
        let row = fixture.stored(&row);

        let created = change_database_column_type(
            &fixture.databases,
            &id,
            1,
            &notes,
            "created_time",
            None,
            None,
        )
        .expect("to created time");
        assert!(
            invalid_ids_of(&fixture, &created, &row).is_empty(),
            "a leftover value is ignored, not reported"
        );
        for value in [json!("2024-01-01"), Value::Null] {
            assert_eq!(
                code(set_property(
                    &fixture,
                    &row,
                    json!({ notes.clone(): value })
                )),
                ErrorCode::ValidationFailed
            );
        }
        let edited = add_database_column(
            &fixture.databases,
            &id,
            2,
            "Edited",
            "last_edited_time",
            None,
            None,
            None,
        )
        .expect("add last edited time");
        let edited_id = column_id(&edited, "Edited");
        assert_eq!(
            code(set_property(&fixture, &row, json!({ edited_id: 5 }))),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            raw_properties(&fixture, &row).get(&notes),
            Some(&json!("kept")),
            "the leftover value stays stored"
        );
    }

    #[test]
    fn a_type_written_by_a_newer_build_is_kept_and_read_only() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "UPDATE databases SET schema = replace(schema, '\"type\":\"text\"', '\"type\":\"relation\"') \
                     WHERE id = ?1",
                    rusqlite::params![id],
                )?;
                Ok(())
            })
            .expect("future type");
        let stored = get_database(&fixture.databases, &id).expect("still readable");
        assert_eq!(
            stored.column(&notes).expect("column").column_type.as_str(),
            "relation"
        );
        assert_eq!(list_databases(&fixture.databases).expect("list").len(), 1);
        let row = fixture.row(&database, "Task");
        assert_eq!(
            code(set_property(&fixture, &row, json!({ notes.clone(): "x" }))),
            ErrorCode::ValidationFailed
        );
        // Another schema change writes the unknown type back unchanged.
        let renamed = rename_database(&fixture.databases, &id, 1, "Renamed").expect("rename");
        assert_eq!(
            renamed.column(&notes).expect("column").column_type.as_str(),
            "relation"
        );
    }

    #[test]
    fn the_view_is_guarded_by_its_own_version_and_never_touches_the_schema() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let due = column_id(&database, "Due");
        assert_eq!(database.view, DatabaseView::default());
        assert_eq!(database.view_version, 1);

        let updated = update_database_view(
            &fixture.databases,
            &id,
            1,
            std::slice::from_ref(&notes),
            Some(SortRequest {
                key: &due,
                direction: "descending",
            }),
            &[],
        )
        .expect("update view");
        assert_eq!(
            (updated.view_version, updated.schema_version),
            (2, 1),
            "a view change does not bump the schema version"
        );
        assert_eq!(updated.view.hidden_column_ids[0].as_str(), notes);
        assert_eq!(
            updated.view.sort.as_ref().map(|sort| sort.key.as_str()),
            Some(due.as_str())
        );

        let stale = update_database_view(&fixture.databases, &id, 1, &[], None, &[])
            .expect_err("stale view version");
        assert_eq!(stale.code, ErrorCode::Conflict);

        // A schema change with the current schema version still succeeds and
        // keeps the view (the two versions are independent).
        let renamed = rename_database(&fixture.databases, &id, 1, "Work").expect("schema change");
        assert_eq!((renamed.schema_version, renamed.view_version), (2, 2));
        assert_eq!(renamed.view, updated.view);

        let missing_column = ColumnId::generate().as_str().to_owned();
        assert_eq!(
            update_database_view(&fixture.databases, &id, 2, &[missing_column], None, &[])
                .expect_err("unknown column")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            update_database_view(
                &fixture.databases,
                &id,
                2,
                &[],
                Some(SortRequest {
                    key: "title",
                    direction: "sideways",
                }),
                &[],
            )
            .expect_err("bad direction")
            .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            update_database_view(&fixture.databases, &id, 0, &[], None, &[])
                .expect_err("invalid version")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            update_database_view(
                &fixture.databases,
                DatabaseId::generate().as_str(),
                1,
                &[],
                None,
                &[]
            )
            .expect_err("missing database")
            .code,
            ErrorCode::NotFound
        );
        let current = get_database(&fixture.databases, &id).expect("current");
        assert_eq!(current.view_version, 2, "failed updates change nothing");
    }

    #[test]
    fn column_widths_are_stored_in_the_view_and_pruned_with_their_column() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let due = column_id(&database, "Due");
        let updated = update_database_view(
            &fixture.databases,
            &id,
            1,
            &[],
            None,
            &[("title", 320), (notes.as_str(), 180), (due.as_str(), 240)],
        )
        .expect("widths");
        assert_eq!(updated.view_version, 2);
        assert_eq!(updated.view.column_widths.len(), 3);
        let read = get_database(&fixture.databases, &id).expect("read back");
        assert_eq!(read.view, updated.view);

        assert_eq!(
            update_database_view(&fixture.databases, &id, 2, &[], None, &[("title", 20)])
                .expect_err("too narrow")
                .code,
            ErrorCode::ValidationFailed
        );
        let missing = ColumnId::generate().as_str().to_owned();
        assert_eq!(
            update_database_view(
                &fixture.databases,
                &id,
                2,
                &[],
                None,
                &[(missing.as_str(), 200)]
            )
            .expect_err("unknown column")
            .code,
            ErrorCode::ValidationFailed
        );

        let deleted = delete_database_column(&fixture.databases, &id, 1, &notes).expect("delete");
        let mut keys: Vec<&str> = deleted
            .view
            .column_widths
            .iter()
            .map(|width| width.key.as_str())
            .collect();
        keys.sort_unstable();
        let mut expected = vec!["title", due.as_str()];
        expected.sort_unstable();
        assert_eq!(keys, expected);
        let cleared = update_database_view(&fixture.databases, &id, 2, &[], None, &[])
            .expect("widths can be cleared");
        assert!(cleared.view.column_widths.is_empty());
    }

    #[test]
    fn deleting_a_column_prunes_it_from_the_view() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let id = database.id.as_str().to_owned();
        let notes = column_id(&database, "Notes");
        let done = column_id(&database, "Done");
        update_database_view(
            &fixture.databases,
            &id,
            1,
            &[notes.clone(), done.clone()],
            Some(SortRequest {
                key: &notes,
                direction: "ascending",
            }),
            &[],
        )
        .expect("view");
        let deleted = delete_database_column(&fixture.databases, &id, 1, &notes).expect("delete");
        assert_eq!(
            deleted
                .view
                .hidden_column_ids
                .iter()
                .map(ColumnId::as_str)
                .collect::<Vec<_>>(),
            vec![done.as_str()]
        );
        assert_eq!(deleted.view.sort, None);
        let cleared = update_database_view(&fixture.databases, &id, 2, &[], None, &[])
            .expect("the pruned view can be written back");
        assert!(cleared.view.hidden_column_ids.is_empty());
    }

    #[test]
    fn rename_row_writes_only_the_title_under_the_version_guard() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        let row = fixture.row(&database, "Untitled");
        let with_content = crate::features::notes::service::update_note(
            &fixture.notes,
            crate::features::notes::service::UpdateNoteInput {
                note_id: row.id.as_str(),
                title: "Untitled",
                content: "Body with [[Host]]".into(),
                expected_version: 1,
            },
        )
        .expect("content");

        let renamed = rename_database_row(
            &fixture.databases,
            row.id.as_str(),
            "  Plan launch  ",
            with_content.version,
        )
        .expect("rename");
        assert_eq!(renamed.title, "Plan launch");
        assert_eq!(renamed.content, "Body with [[Host]]");
        assert_eq!(renamed.version, with_content.version + 1);
        assert_eq!(renamed.database_id.as_ref(), Some(&database.id));

        let error = |result: Result<Note, AppError>| result.expect_err("error").code;
        assert_eq!(
            error(rename_database_row(
                &fixture.databases,
                row.id.as_str(),
                "Stale",
                with_content.version
            )),
            ErrorCode::Conflict
        );
        assert_eq!(
            error(rename_database_row(
                &fixture.databases,
                row.id.as_str(),
                "   ",
                renamed.version
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            error(rename_database_row(
                &fixture.databases,
                host.id.as_str(),
                "Not a row",
                host.version
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            error(rename_database_row(
                &fixture.databases,
                NoteId::generate().as_str(),
                "Missing",
                1
            )),
            ErrorCode::NotFound
        );
        assert_eq!(fixture.stored(&row).title, "Plan launch");
    }

    #[test]
    fn a_row_created_without_a_title_is_untitled() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = standard_database(&fixture, &host);
        for title in [None, Some(""), Some("   ")] {
            let row = create_database_row(&fixture.databases, database.id.as_str(), title, None)
                .expect("row");
            assert_eq!(row.title, "Untitled");
        }
    }

    fn table_row(title: &str, values: &[&str]) -> TableRowDefinition {
        TableRowDefinition {
            title: title.into(),
            values: values.iter().map(|value| (*value).to_owned()).collect(),
        }
    }

    fn names(raw: &[&str]) -> Vec<String> {
        raw.iter().map(|name| (*name).to_owned()).collect()
    }

    fn count(fixture: &Fixture, sql: &str) -> i64 {
        fixture
            .storage
            .with_connection(|conn| Ok(conn.query_row(sql, [], |row| row.get(0))?))
            .expect("count")
    }

    /// Databases and database rows in storage (rows are notes with a `database_id`).
    fn stored_databases_and_rows(fixture: &Fixture) -> (i64, i64) {
        (
            count(fixture, "SELECT COUNT(*) FROM databases"),
            count(
                fixture,
                "SELECT COUNT(*) FROM notes WHERE database_id IS NOT NULL",
            ),
        )
    }

    #[test]
    fn create_database_from_table_writes_text_columns_and_rows_in_order() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let rows = vec![
            table_row("Write spec", &["Ana", "Friday"]),
            table_row("Review", &["Luis"]),
            table_row("Ship", &["", "Monday"]),
            table_row("Celebrate", &[]),
        ];
        let database = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Database",
            &names(&["Owner", "Due"]),
            &rows,
        )
        .expect("database");
        assert_eq!(database.name.as_str(), "Database");
        assert_eq!(database.host_note_id, host.id);
        assert_eq!(database.schema_version, 1);
        let column_names: Vec<&str> = database
            .columns
            .iter()
            .map(|column| column.name.as_str())
            .collect();
        assert_eq!(column_names, vec!["Owner", "Due"]);
        assert!(
            database.columns.iter().all(|column| {
                column.column_type == ColumnType::Text && column.options.is_empty()
            })
        );
        let owner = column_id(&database, "Owner");
        let due = column_id(&database, "Due");
        let snapshot = list_database_rows(&fixture.databases, database.id.as_str()).expect("rows");
        let titles: Vec<&str> = snapshot
            .rows
            .iter()
            .map(|row| row.note.title.as_str())
            .collect();
        assert_eq!(titles, vec!["Write spec", "Review", "Ship", "Celebrate"]);
        let properties: Vec<Map<String, Value>> = snapshot
            .rows
            .iter()
            .map(|row| row.note.properties.clone())
            .collect();
        assert_eq!(
            properties,
            vec![
                patch(json!({ owner.clone(): "Ana", due.clone(): "Friday" })),
                patch(json!({ owner.clone(): "Luis" })),
                patch(json!({ due.clone(): "Monday" })),
                Map::new(),
            ]
        );
        for row in &snapshot.rows {
            assert_eq!(row.note.parent_id.as_ref(), Some(&host.id));
            assert_eq!(row.note.database_id.as_ref(), Some(&database.id));
            assert_eq!(row.note.version, 1);
            assert_eq!(row.note.content, "");
            assert!(row.invalid_column_ids.is_empty());
        }
        // An empty value is not stored at all (no key), like a cleared cell.
        assert_eq!(
            raw_properties(&fixture, &snapshot.rows[2].note),
            patch(json!({ due: "Monday" }))
        );
        // A row created afterwards is listed after the imported ones.
        fixture.row(&database, "Later");
        let snapshot = list_database_rows(&fixture.databases, database.id.as_str()).expect("rows");
        assert_eq!(
            snapshot.rows.last().map(|row| row.note.title.as_str()),
            Some("Later")
        );
    }

    #[test]
    fn create_database_from_table_allows_no_columns_and_no_rows() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Database",
            &[],
            &[table_row("Only a title", &[])],
        )
        .expect("database");
        assert!(database.columns.is_empty());
        let snapshot = list_database_rows(&fixture.databases, database.id.as_str()).expect("rows");
        assert_eq!(snapshot.rows.len(), 1);
        let empty = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Empty",
            &names(&["Owner"]),
            &[],
        )
        .expect("empty database");
        assert!(
            list_database_rows(&fixture.databases, empty.id.as_str())
                .expect("rows")
                .rows
                .is_empty()
        );
    }

    #[test]
    fn create_database_from_table_titles_blank_rows_untitled() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let database = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Database",
            &names(&["Owner"]),
            &[
                table_row("", &["Ana"]),
                table_row("   ", &[]),
                table_row("  Trimmed  ", &[]),
            ],
        )
        .expect("database");
        let titles: Vec<String> = list_database_rows(&fixture.databases, database.id.as_str())
            .expect("rows")
            .rows
            .into_iter()
            .map(|row| row.note.title)
            .collect();
        assert_eq!(titles, vec!["Untitled", "Untitled", "Trimmed"]);
    }

    #[test]
    fn create_database_from_table_rejects_invalid_tables_and_writes_nothing() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let reject = |name: &str, columns: Vec<String>, rows: Vec<TableRowDefinition>| {
            let error = create_database_from_table(
                &fixture.databases,
                host.id.as_str(),
                name,
                &columns,
                &rows,
            )
            .expect_err("invalid table");
            assert_eq!(stored_databases_and_rows(&fixture), (0, 0));
            error.code
        };
        let owner = || names(&["Owner"]);
        // More values than columns.
        assert_eq!(
            reject("Db", owner(), vec![table_row("Row", &["Ana", "extra"])]),
            ErrorCode::ValidationFailed
        );
        // Database name: blank, too long.
        assert_eq!(reject("  ", owner(), vec![]), ErrorCode::ValidationFailed);
        assert_eq!(
            reject(&"n".repeat(81), owner(), vec![]),
            ErrorCode::ValidationFailed
        );
        // Column names: blank, too long; too many columns.
        assert_eq!(
            reject("Db", names(&[""]), vec![]),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            reject("Db", vec!["c".repeat(81)], vec![]),
            ErrorCode::ValidationFailed
        );
        let too_many_columns: Vec<String> = (0..=50).map(|index| format!("c{index}")).collect();
        assert_eq!(
            reject("Db", too_many_columns, vec![]),
            ErrorCode::ValidationFailed
        );
        // A text value over the limit, after a valid row.
        let long_value = "x".repeat(1001);
        assert_eq!(
            reject(
                "Db",
                owner(),
                vec![
                    table_row("Fine", &["Ana"]),
                    table_row("Too long", &[long_value.as_str()])
                ]
            ),
            ErrorCode::ValidationFailed
        );
        // A title over the limit.
        assert_eq!(
            reject("Db", owner(), vec![table_row(&"t".repeat(201), &[])]),
            ErrorCode::ValidationFailed
        );
        // Too many rows.
        let too_many_rows: Vec<TableRowDefinition> = (0..=MAX_TABLE_IMPORT_ROWS)
            .map(|index| table_row(&format!("Row {index}"), &[]))
            .collect();
        assert_eq!(
            reject("Db", owner(), too_many_rows),
            ErrorCode::ValidationFailed
        );
        // Unknown and malformed host note.
        let missing_host = create_database_from_table(
            &fixture.databases,
            NoteId::generate().as_str(),
            "Db",
            &owner(),
            &[table_row("Row", &["Ana"])],
        )
        .expect_err("missing host");
        assert_eq!(missing_host.code, ErrorCode::NotFound);
        let malformed_host =
            create_database_from_table(&fixture.databases, "not-a-uuid", "Db", &owner(), &[])
                .expect_err("malformed host");
        assert_eq!(malformed_host.code, ErrorCode::ValidationFailed);
        assert_eq!(stored_databases_and_rows(&fixture), (0, 0));
    }

    #[test]
    fn create_database_from_table_accepts_the_row_limit() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        let rows: Vec<TableRowDefinition> = (0..MAX_TABLE_IMPORT_ROWS)
            .map(|index| table_row(&format!("Row {index}"), &["v"]))
            .collect();
        let database = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Database",
            &names(&["Value"]),
            &rows,
        )
        .expect("database at the row limit");
        let snapshot = list_database_rows(&fixture.databases, database.id.as_str()).expect("rows");
        assert_eq!(snapshot.rows.len(), MAX_TABLE_IMPORT_ROWS);
        let in_order = snapshot
            .rows
            .iter()
            .enumerate()
            .all(|(index, row)| row.note.title == format!("Row {index}"));
        assert!(in_order);
    }

    #[test]
    fn create_database_from_table_respects_the_databases_per_host_limit() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        for _ in 0..MAX_DATABASES_PER_HOST {
            fixture.database(&host, vec![]);
        }
        let error = create_database_from_table(
            &fixture.databases,
            host.id.as_str(),
            "Extra",
            &names(&["Owner"]),
            &[table_row("Row", &["Ana"])],
        )
        .expect_err("limit");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
        let max = i64::try_from(MAX_DATABASES_PER_HOST).expect("limit fits");
        assert_eq!(stored_databases_and_rows(&fixture), (max, 0));
    }

    #[test]
    fn create_with_rows_rolls_back_the_database_when_a_row_fails() {
        let fixture = Fixture::new();
        let host = fixture.note("Host");
        // Two rows with the same id: the second insert fails mid-transaction.
        let duplicate = NoteId::generate();
        let row = |title: &str| NewTableRow {
            id: duplicate.clone(),
            title: NoteTitle::parse(title).expect("title"),
            properties: Map::new(),
        };
        let result = fixture.databases.create_with_rows(
            NewDatabase {
                id: DatabaseId::generate(),
                host_note_id: host.id.clone(),
                name: parse_database_name("Db").expect("name"),
                columns: Vec::new(),
                now: now_millis(),
            },
            vec![row("First"), row("Second")],
        );
        assert!(result.is_err());
        assert_eq!(stored_databases_and_rows(&fixture), (0, 0));
    }

    /// Row titles of a database in its listed (manual) order.
    fn row_titles(fixture: &Fixture, database: &Database) -> Vec<String> {
        list_database_rows(&fixture.databases, database.id.as_str())
            .expect("rows")
            .rows
            .into_iter()
            .map(|row| row.note.title)
            .collect()
    }

    fn three_rows(fixture: &Fixture) -> (Database, Note, Note, Note) {
        let host = fixture.note("Host");
        let database = standard_database(fixture, &host);
        let a = fixture.row(&database, "A");
        let b = fixture.row(&database, "B");
        let c = fixture.row(&database, "C");
        (database, a, b, c)
    }

    fn ids(notes: &[&Note]) -> Vec<String> {
        notes
            .iter()
            .map(|note| note.id.as_str().to_owned())
            .collect()
    }

    #[test]
    fn new_rows_append_or_land_next_to_an_anchor() {
        let fixture = Fixture::new();
        let (database, a, _, c) = three_rows(&fixture);
        create_database_row(
            &fixture.databases,
            database.id.as_str(),
            Some("Above C"),
            Some((c.id.as_str(), NotePlacement::Before)),
        )
        .expect("above");
        create_database_row(
            &fixture.databases,
            database.id.as_str(),
            Some("Below A"),
            Some((a.id.as_str(), NotePlacement::After)),
        )
        .expect("below");
        fixture.row(&database, "Last");
        assert_eq!(
            row_titles(&fixture, &database),
            vec!["A", "Below A", "B", "Above C", "C", "Last"]
        );

        let other_host = fixture.note("Other host");
        let other = fixture.database(&other_host, vec![]);
        let stranger = fixture.row(&other, "Stranger");
        let refused = create_database_row(
            &fixture.databases,
            database.id.as_str(),
            Some("Nowhere"),
            Some((stranger.id.as_str(), NotePlacement::After)),
        );
        assert_eq!(code(refused), ErrorCode::NotFound);
        assert_eq!(row_titles(&fixture, &database).len(), 6, "nothing was kept");
        let bad_anchor = create_database_row(
            &fixture.databases,
            database.id.as_str(),
            None,
            Some(("not-an-id", NotePlacement::After)),
        );
        assert_eq!(code(bad_anchor), ErrorCode::ValidationFailed);
    }

    #[test]
    fn reorder_moves_a_row_without_editing_it() {
        let fixture = Fixture::new();
        let (database, a, b, c) = three_rows(&fixture);
        let moved = reorder_database_row(
            &fixture.databases,
            database.id.as_str(),
            c.id.as_str(),
            c.version,
            a.id.as_str(),
            NotePlacement::Before,
        )
        .expect("to the top");
        assert_eq!(row_titles(&fixture, &database), vec!["C", "A", "B"]);
        assert_eq!(
            (moved.version, moved.updated_at),
            (c.version, c.updated_at),
            "ordering is not an edit"
        );
        reorder_database_row(
            &fixture.databases,
            database.id.as_str(),
            c.id.as_str(),
            c.version,
            b.id.as_str(),
            NotePlacement::After,
        )
        .expect("to the bottom");
        assert_eq!(row_titles(&fixture, &database), vec!["A", "B", "C"]);
        reorder_database_row(
            &fixture.databases,
            database.id.as_str(),
            a.id.as_str(),
            a.version,
            b.id.as_str(),
            NotePlacement::After,
        )
        .expect("one down");
        assert_eq!(row_titles(&fixture, &database), vec!["B", "A", "C"]);
    }

    #[test]
    fn reorder_refuses_stale_foreign_missing_and_self_anchors() {
        let fixture = Fixture::new();
        let (database, a, b, _) = three_rows(&fixture);
        let reorder = |row: &Note, version: i64, anchor: &str| {
            reorder_database_row(
                &fixture.databases,
                database.id.as_str(),
                row.id.as_str(),
                version,
                anchor,
                NotePlacement::Before,
            )
        };
        assert_eq!(
            code(reorder(&a, a.version + 1, b.id.as_str())),
            ErrorCode::Conflict
        );
        assert_eq!(
            code(reorder(&a, a.version, a.id.as_str())),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(reorder(&a, 0, b.id.as_str())),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(reorder(&a, a.version, NoteId::generate().as_str())),
            ErrorCode::NotFound
        );
        let ghost = Note {
            id: NoteId::generate(),
            ..a.clone()
        };
        assert_eq!(code(reorder(&ghost, 1, b.id.as_str())), ErrorCode::NotFound);
        // A row that left the database (moved elsewhere) is a conflict.
        let other = fixture.database(&fixture.note("Elsewhere"), vec![]);
        let moved = move_row_to_database(
            &fixture.databases,
            b.id.as_str(),
            other.id.as_str(),
            b.version,
        )
        .expect("move");
        assert_eq!(
            code(reorder_database_row(
                &fixture.databases,
                database.id.as_str(),
                moved.id.as_str(),
                moved.version,
                a.id.as_str(),
                NotePlacement::After,
            )),
            ErrorCode::Conflict
        );
        assert_eq!(row_titles(&fixture, &database), vec!["A", "C"]);
    }

    #[test]
    fn moved_in_rows_go_last_in_the_target() {
        let fixture = Fixture::new();
        let (_, a, _, _) = three_rows(&fixture);
        let other = fixture.database(&fixture.note("Other"), vec![]);
        let first = fixture.row(&other, "First");
        fixture.row(&other, "Second");
        reorder_database_row(
            &fixture.databases,
            other.id.as_str(),
            first.id.as_str(),
            first.version,
            first.id.as_str(),
            NotePlacement::After,
        )
        .expect_err("self anchor");
        move_row_to_database(
            &fixture.databases,
            a.id.as_str(),
            other.id.as_str(),
            a.version,
        )
        .expect("move");
        assert_eq!(row_titles(&fixture, &other), vec!["First", "Second", "A"]);
    }

    #[test]
    fn duplicate_copies_values_and_content_right_below_each_source() {
        let fixture = Fixture::new();
        let (database, a, _, c) = three_rows(&fixture);
        let status = column_id(&database, "Status");
        let notes_column = column_id(&database, "Notes");
        let a = update_row_properties(
            &fixture.notes,
            &fixture.databases,
            a.id.as_str(),
            patch(json!({ status.clone(): "Done", notes_column.clone(): "hi" })),
            a.version,
        )
        .expect("values");
        let a = crate::features::notes::service::update_note(
            &fixture.notes,
            crate::features::notes::service::UpdateNoteInput {
                note_id: a.id.as_str(),
                title: "A",
                content: "Body with [[C]]".into(),
                expected_version: a.version,
            },
        )
        .expect("content");
        crate::features::notes::service::pin_note(&fixture.notes, a.id.as_str()).expect("pin");

        let copies =
            duplicate_database_rows(&fixture.databases, database.id.as_str(), &ids(&[&a, &c]))
                .expect("duplicate");
        assert_eq!(copies.len(), 2);
        let copy = &copies[0];
        assert_ne!(copy.id, a.id);
        assert_eq!(copy.title, "A");
        assert_eq!(copy.content, "Body with [[C]]");
        assert_eq!(copy.properties, a.properties);
        assert_eq!(copy.database_id.as_ref(), Some(&database.id));
        assert_eq!(copy.parent_id, a.parent_id);
        assert_eq!(copy.version, 1);
        assert_eq!(copy.pinned_at, None, "pins are not copied");
        assert_eq!(
            row_titles(&fixture, &database),
            vec!["A", "A", "B", "C", "C"]
        );
        let listed: Vec<NoteId> = list_database_rows(&fixture.databases, database.id.as_str())
            .expect("rows")
            .rows
            .into_iter()
            .map(|row| row.note.id)
            .collect();
        assert_eq!(listed[1], copy.id, "the copy sits right below its source");
        assert_eq!(listed[4], copies[1].id);
        let links = count(
            &fixture,
            &format!(
                "SELECT COUNT(*) FROM note_links WHERE source_note_id = '{}'",
                copy.id.as_str()
            ),
        );
        assert_eq!(links, 1, "the copy's links are indexed");
    }

    #[test]
    fn duplicate_is_all_or_nothing() {
        let fixture = Fixture::new();
        let (database, a, _, _) = three_rows(&fixture);
        let before = stored_databases_and_rows(&fixture);
        let missing = duplicate_database_rows(
            &fixture.databases,
            database.id.as_str(),
            &[
                a.id.as_str().to_owned(),
                NoteId::generate().as_str().to_owned(),
            ],
        );
        assert_eq!(code(missing), ErrorCode::NotFound);
        let stranger = fixture.row(&fixture.database(&fixture.note("O"), vec![]), "S");
        let foreign = duplicate_database_rows(
            &fixture.databases,
            database.id.as_str(),
            &ids(&[&a, &stranger]),
        );
        assert_eq!(code(foreign), ErrorCode::Conflict);
        let (_, rows_before) = before;
        assert_eq!(stored_databases_and_rows(&fixture).1, rows_before + 1);
        assert_eq!(
            code(duplicate_database_rows(
                &fixture.databases,
                DatabaseId::generate().as_str(),
                &ids(&[&a]),
            )),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn bulk_row_ids_are_bounded_and_distinct() {
        let fixture = Fixture::new();
        let (database, a, _, _) = three_rows(&fixture);
        let id = database.id.as_str();
        assert_eq!(
            code(delete_database_rows(&fixture.databases, id, &[])),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(delete_database_rows(
                &fixture.databases,
                id,
                &[a.id.as_str().to_owned(), a.id.as_str().to_owned()],
            )),
            ErrorCode::ValidationFailed
        );
        let too_many: Vec<String> = (0..=MAX_ROWS_PER_ACTION)
            .map(|_| NoteId::generate().as_str().to_owned())
            .collect();
        assert_eq!(
            code(delete_database_rows(&fixture.databases, id, &too_many)),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(duplicate_database_rows(&fixture.databases, id, &too_many)),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            code(delete_database_rows(
                &fixture.databases,
                id,
                &["x".to_owned()]
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(row_titles(&fixture, &database).len(), 3);
    }

    /// Hosts a meeting in `note` with `status` (no public command sets it).
    fn host_meeting(fixture: &Fixture, note: &Note, status: &str) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "INSERT INTO meetings (id, title, status, note_id, created_at, updated_at, \
                     running_since) VALUES (?1, 'Meeting', ?2, ?3, 1, 1, \
                     CASE WHEN ?2 = 'recording' THEN 1 END)",
                    rusqlite::params![id, status, note.id.as_str()],
                )?;
                Ok(())
            })
            .expect("meeting");
        id
    }

    fn meeting_exists(fixture: &Fixture, id: &str) -> bool {
        fixture
            .storage
            .with_connection(|conn| {
                Ok(conn.query_row(
                    "SELECT EXISTS (SELECT 1 FROM meetings WHERE id = ?1)",
                    [id],
                    |row| row.get(0),
                )?)
            })
            .expect("exists")
    }

    #[test]
    fn bulk_delete_is_refused_while_a_meeting_below_a_row_is_live() {
        let fixture = Fixture::new();
        let (database, a, b, _) = three_rows(&fixture);
        let child = fixture.note("Child of B");
        fixture.nest(&child, &b);
        let live = host_meeting(&fixture, &child, "recording");
        let ended = host_meeting(&fixture, &a, "ended");

        assert_eq!(
            code(delete_database_rows(
                &fixture.databases,
                database.id.as_str(),
                &ids(&[&a, &b]),
            )),
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            row_titles(&fixture, &database).len(),
            3,
            "the whole call is refused"
        );
        assert!(meeting_exists(&fixture, &live) && meeting_exists(&fixture, &ended));

        // Once it ends, the delete goes through the row to its child page and
        // takes both meetings with it.
        fixture
            .storage
            .with_connection(|conn| {
                conn.execute(
                    "UPDATE meetings SET status = 'ended', running_since = NULL WHERE id = ?1",
                    [live.as_str()],
                )?;
                Ok(())
            })
            .expect("end");
        delete_database_rows(&fixture.databases, database.id.as_str(), &ids(&[&a, &b]))
            .expect("delete");
        assert!(!meeting_exists(&fixture, &live) && !meeting_exists(&fixture, &ended));
        assert_eq!(
            code(get_note(&fixture.notes, child.id.as_str())),
            ErrorCode::NotFound
        );
    }

    #[test]
    fn bulk_delete_removes_rows_in_one_transaction() {
        let fixture = Fixture::new();
        let (database, a, b, c) = three_rows(&fixture);
        let child = fixture.note("Child of A");
        fixture.nest(&child, &a);
        let gone = NoteId::generate().as_str().to_owned();
        let deleted = delete_database_rows(
            &fixture.databases,
            database.id.as_str(),
            &[a.id.as_str().to_owned(), gone, c.id.as_str().to_owned()],
        )
        .expect("delete");
        assert_eq!(
            deleted,
            vec![a.id.clone(), c.id.clone()],
            "missing ids are skipped"
        );
        assert_eq!(row_titles(&fixture, &database), vec!["B"]);
        assert_eq!(
            code(get_note(&fixture.notes, child.id.as_str())),
            ErrorCode::NotFound,
            "child pages go with their row, like any note"
        );

        // A note that is not a row of the database refuses the whole call.
        let page = fixture.note("Page");
        let refused =
            delete_database_rows(&fixture.databases, database.id.as_str(), &ids(&[&b, &page]));
        assert_eq!(code(refused), ErrorCode::Conflict);
        assert_eq!(
            row_titles(&fixture, &database),
            vec!["B"],
            "nothing deleted"
        );
        fixture.stored(&page);
        assert_eq!(
            code(delete_database_rows(
                &fixture.databases,
                DatabaseId::generate().as_str(),
                &ids(&[&b]),
            )),
            ErrorCode::NotFound
        );
    }
}
