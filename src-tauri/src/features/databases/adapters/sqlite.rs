//! SQLite adapter for `DatabaseRepository`. Row types stay private to this module.

use crate::features::databases::domain::{
    BoundedName, Column, ColumnId, ColumnType, Database, DatabaseId, MAX_DATABASES_PER_HOST,
    SchemaChange, apply_schema_change,
};
use crate::features::databases::ports::{
    CreateDatabaseOutcome, CreateRowOutcome, DatabaseRepository, DatabaseSummary, DatabaseWithRows,
    MoveRowOutcome, NewDatabase, NewRow, RowWriteOutcome, SchemaWriteOutcome, UnlinkRowOutcome,
};
use crate::features::notes::adapters::sqlite::{is_self_or_descendant, load_note};
use crate::features::notes::domain::{Note, NoteId};
use crate::features::notes::links::normalize_link_key;
use crate::ipc::error::AppError;
use crate::persistence::Database as Storage;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::sync::Arc;

pub struct SqliteDatabaseRepository {
    storage: Arc<Storage>,
}

impl SqliteDatabaseRepository {
    pub fn new(storage: Arc<Storage>) -> Self {
        Self { storage }
    }
}

/// On-disk shape of one column inside `databases.schema` (not an IPC DTO).
#[derive(Serialize, Deserialize)]
struct StoredColumn {
    id: String,
    name: String,
    #[serde(rename = "type")]
    column_type: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    options: Vec<String>,
}

fn encode_schema(columns: &[Column]) -> Result<String, AppError> {
    let stored: Vec<StoredColumn> = columns
        .iter()
        .map(|column| StoredColumn {
            id: column.id.as_str().to_owned(),
            name: column.name.as_str().to_owned(),
            column_type: column.column_type.as_str().to_owned(),
            options: column.options.clone(),
        })
        .collect();
    serde_json::to_string(&stored)
        .map_err(|_| AppError::internal("The schema could not be encoded."))
}

fn decode_schema(raw: &str) -> Result<Vec<Column>, AppError> {
    let corrupt = || AppError::storage("A stored database schema is invalid.");
    let stored: Vec<StoredColumn> = serde_json::from_str(raw).map_err(|_| corrupt())?;
    stored
        .into_iter()
        .map(|column| {
            Ok(Column {
                id: ColumnId::from_stored(column.id),
                name: BoundedName::from_stored(column.name),
                column_type: ColumnType::parse(&column.column_type).map_err(|_| corrupt())?,
                options: column.options,
            })
        })
        .collect()
}

fn encode_properties(properties: &Map<String, Value>) -> Result<String, AppError> {
    serde_json::to_string(properties)
        .map_err(|_| AppError::internal("The row properties could not be encoded."))
}

fn load_database(conn: &Connection, id: &str) -> Result<Option<Database>, AppError> {
    let row: Option<(String, String, String, String, i64, i64, i64)> = conn
        .query_row(
            "SELECT id, host_note_id, name, schema, schema_version, created_at, updated_at \
             FROM databases WHERE id = ?1",
            params![id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            },
        )
        .optional()?;
    let Some((id, host, name, schema, schema_version, created_at, updated_at)) = row else {
        return Ok(None);
    };
    Ok(Some(Database {
        id: DatabaseId::from_stored(id),
        host_note_id: NoteId::from_stored(host),
        name: BoundedName::from_stored(name),
        columns: decode_schema(&schema)?,
        schema_version,
        created_at,
        updated_at,
    }))
}

/// Host note of a database, `None` when the database does not exist.
fn host_of(conn: &Connection, database_id: &str) -> Result<Option<String>, AppError> {
    Ok(conn
        .query_row(
            "SELECT host_note_id FROM databases WHERE id = ?1",
            params![database_id],
            |row| row.get(0),
        )
        .optional()?)
}

/// Row ids of a database (host-independent), newest updated first.
fn row_ids(conn: &Connection, database_id: &str) -> Result<Vec<String>, AppError> {
    let mut statement = conn
        .prepare("SELECT id FROM notes WHERE database_id = ?1 ORDER BY updated_at DESC, id ASC")?;
    let ids = statement
        .query_map(params![database_id], |row| row.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    Ok(ids)
}

fn load_rows(conn: &Connection, database_id: &str) -> Result<Vec<Note>, AppError> {
    let mut rows = Vec::new();
    for id in row_ids(conn, database_id)? {
        if let Some(note) = load_note(conn, &id)? {
            rows.push(note);
        }
    }
    Ok(rows)
}

/// Moves ordinary child pages (not database rows) of `row_id` under `new_parent`.
/// Database rows keep their host, which is the row itself.
fn reparent_ordinary_children(
    conn: &Connection,
    row_id: &str,
    new_parent: Option<&str>,
) -> Result<(), AppError> {
    conn.execute(
        "UPDATE notes SET parent_id = ?2 WHERE parent_id = ?1 AND database_id IS NULL",
        params![row_id, new_parent],
    )?;
    Ok(())
}

impl DatabaseRepository for SqliteDatabaseRepository {
    fn create(&self, database: NewDatabase) -> Result<CreateDatabaseOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let host = database.host_note_id.as_str();
            let host_exists: Option<i64> = tx
                .query_row("SELECT 1 FROM notes WHERE id = ?1", params![host], |row| {
                    row.get(0)
                })
                .optional()?;
            if host_exists.is_none() {
                return Ok(CreateDatabaseOutcome::HostNotFound);
            }
            let existing: i64 = tx.query_row(
                "SELECT COUNT(*) FROM databases WHERE host_note_id = ?1",
                params![host],
                |row| row.get(0),
            )?;
            if usize::try_from(existing).unwrap_or(usize::MAX) >= MAX_DATABASES_PER_HOST {
                return Ok(CreateDatabaseOutcome::LimitReached);
            }
            let schema = encode_schema(&database.columns)?;
            tx.execute(
                "INSERT INTO databases (id, host_note_id, name, schema, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![
                    database.id.as_str(),
                    host,
                    database.name.as_str(),
                    schema,
                    database.now
                ],
            )?;
            let created = load_database(&tx, database.id.as_str())?;
            tx.commit()?;
            created
                .map(CreateDatabaseOutcome::Created)
                .ok_or_else(|| AppError::internal("The created database could not be read back."))
        })
    }

    fn get(&self, id: &DatabaseId) -> Result<Option<Database>, AppError> {
        self.storage
            .with_connection(|conn| load_database(conn, id.as_str()))
    }

    fn list(&self) -> Result<Vec<DatabaseSummary>, AppError> {
        self.storage.with_connection(|conn| {
            let mut statement = conn.prepare(
                "SELECT d.id, d.host_note_id, d.name, d.schema, d.schema_version, n.title \
                 FROM databases d JOIN notes n ON n.id = d.host_note_id \
                 ORDER BY d.name COLLATE NOCASE ASC, d.id ASC",
            )?;
            let raw = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, String>(5)?,
                    ))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            raw.into_iter()
                .map(|(id, host, name, schema, schema_version, host_title)| {
                    Ok(DatabaseSummary {
                        id: DatabaseId::from_stored(id),
                        name: BoundedName::from_stored(name),
                        host_note_id: NoteId::from_stored(host),
                        host_title,
                        schema_version,
                        column_count: decode_schema(&schema)?.len(),
                    })
                })
                .collect()
        })
    }

    fn get_with_rows(&self, id: &DatabaseId) -> Result<Option<DatabaseWithRows>, AppError> {
        self.storage.with_connection(|conn| {
            // A read transaction keeps the database and its rows in one snapshot.
            let tx = conn.transaction()?;
            let Some(database) = load_database(&tx, id.as_str())? else {
                return Ok(None);
            };
            let rows = load_rows(&tx, id.as_str())?;
            tx.commit()?;
            Ok(Some(DatabaseWithRows { database, rows }))
        })
    }

    fn create_row(&self, row: NewRow) -> Result<CreateRowOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(host) = host_of(&tx, row.database_id.as_str())? else {
                return Ok(CreateRowOutcome::DatabaseNotFound);
            };
            tx.execute(
                "INSERT INTO notes (id, title, title_key, content, parent_id, database_id, properties, \
                 version, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, '', ?4, ?5, '{}', 1, ?6, ?6)",
                params![
                    row.id.as_str(),
                    row.title.as_str(),
                    normalize_link_key(row.title.as_str()),
                    host,
                    row.database_id.as_str(),
                    row.now
                ],
            )?;
            let created = load_note(&tx, row.id.as_str())?;
            tx.commit()?;
            created
                .map(Box::new)
                .map(CreateRowOutcome::Created)
                .ok_or_else(|| AppError::internal("The created row could not be read back."))
        })
    }

    fn update_row_properties(
        &self,
        id: &NoteId,
        expected_version: i64,
        database_id: &DatabaseId,
        properties: Map<String, Value>,
        now: i64,
    ) -> Result<RowWriteOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(RowWriteOutcome::NotFound);
            };
            if current.version != expected_version
                || current.database_id.as_ref() != Some(database_id)
            {
                return Ok(RowWriteOutcome::VersionMismatch);
            }
            let changed = tx.execute(
                "UPDATE notes SET properties = ?2, version = version + 1, updated_at = ?3 \
                 WHERE id = ?1 AND version = ?4 AND database_id = ?5",
                params![
                    id.as_str(),
                    encode_properties(&properties)?,
                    now,
                    expected_version,
                    database_id.as_str()
                ],
            )?;
            if changed == 0 {
                return Ok(RowWriteOutcome::VersionMismatch);
            }
            let updated = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(updated
                .map(Box::new)
                .map_or(RowWriteOutcome::NotFound, RowWriteOutcome::Updated))
        })
    }

    fn move_row(
        &self,
        id: &NoteId,
        expected_version: i64,
        target: &DatabaseId,
        now: i64,
    ) -> Result<MoveRowOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(MoveRowOutcome::NotFound);
            };
            if current.version != expected_version {
                return Ok(MoveRowOutcome::VersionMismatch);
            }
            let Some(host) = host_of(&tx, target.as_str())? else {
                return Ok(MoveRowOutcome::DatabaseNotFound);
            };
            if is_self_or_descendant(&tx, &host, id.as_str())? {
                return Ok(MoveRowOutcome::IntoOwnDescendant);
            }
            let old_parent = current.parent_id.as_ref().map(NoteId::as_str);
            reparent_ordinary_children(&tx, id.as_str(), old_parent)?;
            let changed = tx.execute(
                "UPDATE notes SET parent_id = ?2, database_id = ?3, version = version + 1, \
                 updated_at = ?4 WHERE id = ?1 AND version = ?5",
                params![id.as_str(), host, target.as_str(), now, expected_version],
            )?;
            if changed == 0 {
                return Ok(MoveRowOutcome::VersionMismatch);
            }
            let moved = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(moved
                .map(Box::new)
                .map_or(MoveRowOutcome::NotFound, MoveRowOutcome::Moved))
        })
    }

    fn unlink_row(
        &self,
        id: &NoteId,
        expected_version: i64,
        now: i64,
    ) -> Result<UnlinkRowOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(UnlinkRowOutcome::NotFound);
            };
            if current.version != expected_version {
                return Ok(UnlinkRowOutcome::VersionMismatch);
            }
            if current.database_id.is_none() {
                return Ok(UnlinkRowOutcome::NotARow);
            }
            let parent = current.parent_id.as_ref().map(NoteId::as_str);
            reparent_ordinary_children(&tx, id.as_str(), parent)?;
            let changed = tx.execute(
                "UPDATE notes SET database_id = NULL, version = version + 1, updated_at = ?2 \
                 WHERE id = ?1 AND version = ?3 AND database_id IS NOT NULL",
                params![id.as_str(), now, expected_version],
            )?;
            if changed == 0 {
                return Ok(UnlinkRowOutcome::VersionMismatch);
            }
            let unlinked = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(unlinked
                .map(Box::new)
                .map_or(UnlinkRowOutcome::NotFound, UnlinkRowOutcome::Unlinked))
        })
    }

    fn delete(&self, id: &DatabaseId) -> Result<bool, AppError> {
        self.storage.with_connection(|conn| {
            // `ON DELETE SET NULL` on notes.database_id leaves the rows as pages.
            let tx = conn.transaction()?;
            let affected =
                tx.execute("DELETE FROM databases WHERE id = ?1", params![id.as_str()])?;
            tx.commit()?;
            Ok(affected > 0)
        })
    }

    fn change_schema(
        &self,
        id: &DatabaseId,
        expected_schema_version: i64,
        change: SchemaChange,
        now: i64,
    ) -> Result<SchemaWriteOutcome, AppError> {
        self.storage.with_connection(|conn| {
            // Any error below drops the transaction, which rolls the schema back.
            let tx = conn.transaction()?;
            let Some(mut database) = load_database(&tx, id.as_str())? else {
                return Ok(SchemaWriteOutcome::NotFound);
            };
            if database.schema_version != expected_schema_version {
                return Ok(SchemaWriteOutcome::VersionMismatch);
            }
            apply_schema_change(&mut database, change)?;
            let changed = tx.execute(
                "UPDATE databases SET name = ?2, schema = ?3, schema_version = ?4, updated_at = ?5 \
                 WHERE id = ?1 AND schema_version = ?6",
                params![
                    id.as_str(),
                    database.name.as_str(),
                    encode_schema(&database.columns)?,
                    database.schema_version,
                    now,
                    expected_schema_version
                ],
            )?;
            if changed == 0 {
                return Ok(SchemaWriteOutcome::VersionMismatch);
            }
            let updated = load_database(&tx, id.as_str())?;
            tx.commit()?;
            Ok(updated.map_or(SchemaWriteOutcome::NotFound, SchemaWriteOutcome::Updated))
        })
    }
}
