//! Persistence port for databases and their rows.
//!
//! Every mutating method runs in one transaction and checks its invariants
//! atomically. Row writes are guarded by `notes.version` like note updates.

use super::domain::{BoundedName, Column, Database, DatabaseId, DatabaseView, SchemaChange};
use crate::features::notes::domain::{Note, NoteId, NoteTitle};
use crate::ipc::error::AppError;
use serde_json::{Map, Value};

pub struct NewDatabase {
    pub id: DatabaseId,
    pub host_note_id: NoteId,
    pub name: BoundedName,
    pub columns: Vec<Column>,
    pub now: i64,
}

/// A row of a database created from a table: its validated title and values.
pub struct NewTableRow {
    pub id: NoteId,
    pub title: NoteTitle,
    /// Values keyed by column id (empty cells have no key).
    pub properties: Map<String, Value>,
}

pub enum CreateDatabaseOutcome {
    Created(Box<Database>),
    HostNotFound,
    LimitReached,
}

pub struct NewRow {
    pub id: NoteId,
    pub database_id: DatabaseId,
    pub title: NoteTitle,
    pub now: i64,
}

/// Note-carrying variants are boxed: a note is far larger than the other variants.
pub enum CreateRowOutcome {
    Created(Box<Note>),
    DatabaseNotFound,
}

/// A database as listed across the workspace, with its host title and column count.
pub struct DatabaseSummary {
    pub id: DatabaseId,
    pub name: BoundedName,
    pub host_note_id: NoteId,
    pub host_title: String,
    pub schema_version: i64,
    pub column_count: usize,
}

/// A database with its rows, read in one snapshot.
pub struct DatabaseWithRows {
    pub database: Database,
    pub rows: Vec<Note>,
}

pub enum RowWriteOutcome {
    Updated(Box<Note>),
    NotFound,
    VersionMismatch,
}

pub enum SchemaWriteOutcome {
    Updated(Box<Database>),
    NotFound,
    /// The stored `schema_version` differs from the caller's expected version.
    VersionMismatch,
}

pub enum ViewWriteOutcome {
    Updated(Box<Database>),
    NotFound,
    /// The stored `view_version` differs from the caller's expected version.
    VersionMismatch,
}

pub enum RenameRowOutcome {
    Renamed(Box<Note>),
    NotFound,
    VersionMismatch,
    NotARow,
}

pub enum MoveRowOutcome {
    Moved(Box<Note>),
    NotFound,
    VersionMismatch,
    DatabaseNotFound,
    /// The target host is the note itself or one of its descendants.
    IntoOwnDescendant,
}

pub enum UnlinkRowOutcome {
    Unlinked(Box<Note>),
    NotFound,
    VersionMismatch,
    NotARow,
}

pub trait DatabaseRepository {
    fn create(&self, database: NewDatabase) -> Result<CreateDatabaseOutcome, AppError>;
    /// Creates the database and its rows in one transaction, with the host and limit
    /// checks of `create`: a refusal or a failure writes nothing. Rows are child notes
    /// of the host, created in the given order (the first row is listed first).
    fn create_with_rows(
        &self,
        database: NewDatabase,
        rows: Vec<NewTableRow>,
    ) -> Result<CreateDatabaseOutcome, AppError>;
    fn get(&self, id: &DatabaseId) -> Result<Option<Database>, AppError>;
    /// Every database in the workspace, ordered by name (case-insensitive) then id.
    fn list(&self) -> Result<Vec<DatabaseSummary>, AppError>;
    fn get_with_rows(&self, id: &DatabaseId) -> Result<Option<DatabaseWithRows>, AppError>;
    fn create_row(&self, row: NewRow) -> Result<CreateRowOutcome, AppError>;
    /// Replaces the row's property object. Writes only when the stored version is
    /// `expected_version` and the row still belongs to `database_id`.
    fn update_row_properties(
        &self,
        id: &NoteId,
        expected_version: i64,
        database_id: &DatabaseId,
        properties: Map<String, Value>,
        now: i64,
    ) -> Result<RowWriteOutcome, AppError>;
    /// Reparents the row under the target's host and keeps its properties. Ordinary
    /// child pages move to the old parent; database rows hosted by the row stay.
    fn move_row(
        &self,
        id: &NoteId,
        expected_version: i64,
        target: &DatabaseId,
        now: i64,
    ) -> Result<MoveRowOutcome, AppError>;
    /// Clears the membership; the row stays a page under its host.
    fn unlink_row(
        &self,
        id: &NoteId,
        expected_version: i64,
        now: i64,
    ) -> Result<UnlinkRowOutcome, AppError>;
    /// Removes the database; its rows become ordinary pages. Returns `false` when missing.
    fn delete(&self, id: &DatabaseId) -> Result<bool, AppError>;
    /// Applies one schema change in a single transaction. Writes only when the stored
    /// `schema_version` equals `expected_schema_version`; the change is validated
    /// against the stored schema inside that transaction.
    fn change_schema(
        &self,
        id: &DatabaseId,
        expected_schema_version: i64,
        change: SchemaChange,
        now: i64,
    ) -> Result<SchemaWriteOutcome, AppError>;
    /// Replaces the table view. Writes only when the stored `view_version` equals
    /// `expected_view_version`; the columns it names are checked against the stored
    /// schema in the same transaction. Never touches the schema or row values.
    fn update_view(
        &self,
        id: &DatabaseId,
        expected_view_version: i64,
        view: DatabaseView,
    ) -> Result<ViewWriteOutcome, AppError>;
    /// Renames a row (title only; its content is never written) under the
    /// `notes.version` guard, with the rename propagation of a note title change.
    fn rename_row(
        &self,
        id: &NoteId,
        title: &NoteTitle,
        expected_version: i64,
        now: i64,
    ) -> Result<RenameRowOutcome, AppError>;
}
