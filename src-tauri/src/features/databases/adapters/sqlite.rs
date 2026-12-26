//! SQLite adapter for `DatabaseRepository`. Row types stay private to this module.

use crate::features::databases::domain::{
    BoundedName, Column, ColumnId, ColumnType, ColumnWidth, ColumnWidthKey, Database, DatabaseId,
    DatabaseView, MAX_COLUMN_WIDTHS, MAX_DATABASES_PER_HOST, OptionColor, SchemaChange,
    SelectOption, SortDirection, SortKey, ViewSort, apply_schema_change,
};
use crate::features::databases::ports::{
    CreateDatabaseOutcome, CreateRowOutcome, DatabaseRepository, DatabaseSummary, DatabaseWithRows,
    DeleteRowsOutcome, DuplicateRowsOutcome, MoveRowOutcome, NewDatabase, NewRow, NewTableRow,
    RenameRowOutcome, ReorderRowOutcome, RowAnchor, RowCopy, RowWriteOutcome, SchemaWriteOutcome,
    UnlinkRowOutcome, ViewWriteOutcome,
};
use crate::features::meetings::adapters::sqlite::{
    has_live_meeting_in_note_tree, live_meeting_in_note_error,
};
use crate::features::notes::adapters::sqlite::{
    apply_update, is_self_or_descendant, load_note, write_link_index,
};
use crate::features::notes::domain::{Note, NoteId, NotePlacement, NoteTitle, random_note_icon};
use crate::features::notes::links::normalize_link_key;
use crate::features::notes::ports::UpdateNoteOutcome;
use crate::ipc::error::AppError;
use crate::persistence::Database as Storage;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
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
/// Option colors live in a map beside the plain name list, so a build that does
/// not know colors still reads the options; options without an entry are `default`.
#[derive(Serialize, Deserialize)]
struct StoredColumn {
    id: String,
    name: String,
    #[serde(rename = "type")]
    column_type: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    options: Vec<String>,
    #[serde(
        default,
        rename = "optionColors",
        skip_serializing_if = "BTreeMap::is_empty"
    )]
    option_colors: BTreeMap<String, String>,
}

fn encode_schema(columns: &[Column]) -> Result<String, AppError> {
    let stored: Vec<StoredColumn> = columns
        .iter()
        .map(|column| StoredColumn {
            id: column.id.as_str().to_owned(),
            name: column.name.as_str().to_owned(),
            column_type: column.column_type.as_str().to_owned(),
            options: column
                .options
                .iter()
                .map(|option| option.name.clone())
                .collect(),
            option_colors: column
                .options
                .iter()
                .filter(|option| option.color != OptionColor::Default)
                .map(|option| (option.name.clone(), option.color.as_str().to_owned()))
                .collect(),
        })
        .collect();
    serde_json::to_string(&stored)
        .map_err(|_| AppError::internal("The schema could not be encoded."))
}

/// Decodes the stored schema. A type this build does not know (written by a newer
/// build) is kept as `Unsupported` instead of failing the whole database.
fn decode_schema(raw: &str) -> Result<Vec<Column>, AppError> {
    let stored: Vec<StoredColumn> = serde_json::from_str(raw)
        .map_err(|_| AppError::storage("A stored database schema is invalid."))?;
    Ok(stored
        .into_iter()
        .map(|column| Column {
            id: ColumnId::from_stored(column.id),
            name: BoundedName::from_stored(column.name),
            column_type: ColumnType::from_stored(column.column_type),
            options: column
                .options
                .into_iter()
                .map(|name| SelectOption {
                    color: column
                        .option_colors
                        .get(&name)
                        .map_or(OptionColor::Default, |raw| OptionColor::from_stored(raw)),
                    name,
                })
                .collect(),
        })
        .collect())
}

/// Gives every row of `database_id` whose `column_id` value is the select
/// option `from` the value `to` (bumping its version). Runs inside the caller's
/// transaction, together with the schema change that renamed the option.
fn rename_option_values(
    conn: &Connection,
    database_id: &str,
    column_id: &str,
    from: &str,
    to: &str,
    now: i64,
) -> Result<(), AppError> {
    let rows: Vec<(String, String)> = {
        let mut statement =
            conn.prepare("SELECT id, properties FROM notes WHERE database_id = ?1")?;
        let mapped = statement.query_map(params![database_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        mapped.collect::<Result<_, _>>()?
    };
    for (id, raw) in rows {
        let Ok(Value::Object(mut properties)) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        if properties.get(column_id).and_then(Value::as_str) != Some(from) {
            continue;
        }
        properties.insert(column_id.to_owned(), Value::String(to.to_owned()));
        conn.execute(
            "UPDATE notes SET properties = ?2, version = version + 1, updated_at = ?3 \
             WHERE id = ?1",
            params![id, encode_properties(&properties)?, now],
        )?;
    }
    Ok(())
}

/// On-disk shape of `databases.view` (camelCase JSON, not an IPC DTO).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredView<'a> {
    hidden_column_ids: Vec<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sort: Option<StoredSort<'a>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    column_widths: BTreeMap<&'a str, u32>,
}

#[derive(Serialize)]
struct StoredSort<'a> {
    key: &'a str,
    direction: &'static str,
}

fn encode_view(view: &DatabaseView) -> Result<String, AppError> {
    let stored = StoredView {
        hidden_column_ids: view
            .hidden_column_ids
            .iter()
            .map(ColumnId::as_str)
            .collect(),
        sort: view.sort.as_ref().map(|sort| StoredSort {
            key: sort.key.as_str(),
            direction: sort.direction.as_str(),
        }),
        column_widths: view
            .column_widths
            .iter()
            .map(|width| (width.key.as_str(), width.width))
            .collect(),
    };
    serde_json::to_string(&stored).map_err(|_| AppError::internal("The view could not be encoded."))
}

/// Decodes `databases.view` leniently: a view is presentation only, so entries
/// that do not parse are dropped (never an error), then the view is pruned of
/// columns that no longer exist.
fn decode_view(raw: &str, columns: &[Column]) -> DatabaseView {
    let Ok(Value::Object(stored)) = serde_json::from_str::<Value>(raw) else {
        return DatabaseView::default();
    };
    let hidden_column_ids = stored
        .get("hiddenColumnIds")
        .and_then(Value::as_array)
        .map(|ids| {
            ids.iter()
                .filter_map(Value::as_str)
                .filter_map(|id| ColumnId::parse(id).ok())
                .collect()
        })
        .unwrap_or_default();
    let sort = stored.get("sort").and_then(|sort| {
        let key = SortKey::parse(sort.get("key")?.as_str()?).ok()?;
        let direction = SortDirection::parse(sort.get("direction")?.as_str()?).ok()?;
        Some(ViewSort { key, direction })
    });
    let column_widths = stored
        .get("columnWidths")
        .and_then(Value::as_object)
        .map(|widths| {
            widths
                .iter()
                .filter_map(|(key, width)| {
                    ColumnWidth::bounded(ColumnWidthKey::parse(key).ok()?, width.as_i64()?)
                })
                .take(MAX_COLUMN_WIDTHS)
                .collect()
        })
        .unwrap_or_default();
    DatabaseView {
        hidden_column_ids,
        sort,
        column_widths,
    }
    .pruned(columns)
}

fn encode_properties(properties: &Map<String, Value>) -> Result<String, AppError> {
    serde_json::to_string(properties)
        .map_err(|_| AppError::internal("The row properties could not be encoded."))
}

/// Persistence row of `databases`; never leaves this module.
struct DatabaseRow {
    id: String,
    host_note_id: String,
    name: String,
    schema: String,
    schema_version: i64,
    view: String,
    view_version: i64,
    created_at: i64,
    updated_at: i64,
}

impl DatabaseRow {
    fn into_domain(self) -> Result<Database, AppError> {
        let columns = decode_schema(&self.schema)?;
        let view = decode_view(&self.view, &columns);
        Ok(Database {
            id: DatabaseId::from_stored(self.id),
            host_note_id: NoteId::from_stored(self.host_note_id),
            name: BoundedName::from_stored(self.name),
            columns,
            schema_version: self.schema_version,
            view,
            view_version: self.view_version,
            created_at: self.created_at,
            updated_at: self.updated_at,
        })
    }
}

fn load_database(conn: &Connection, id: &str) -> Result<Option<Database>, AppError> {
    conn.query_row(
        "SELECT id, host_note_id, name, schema, schema_version, view, view_version, \
         created_at, updated_at FROM databases WHERE id = ?1",
        params![id],
        |row| {
            Ok(DatabaseRow {
                id: row.get(0)?,
                host_note_id: row.get(1)?,
                name: row.get(2)?,
                schema: row.get(3)?,
                schema_version: row.get(4)?,
                view: row.get(5)?,
                view_version: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        },
    )
    .optional()?
    .map(DatabaseRow::into_domain)
    .transpose()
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

/// Row ids of a database (host-independent) in their manual order (`row_position`,
/// then creation order), so editing a row never moves it (contract §10.5). A view
/// sort is applied by the UI.
fn row_ids(conn: &Connection, database_id: &str) -> Result<Vec<String>, AppError> {
    let mut statement = conn.prepare(
        "SELECT id FROM notes WHERE database_id = ?1 \
         ORDER BY row_position ASC, created_at ASC, id ASC",
    )?;
    let ids = statement
        .query_map(params![database_id], |row| row.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    Ok(ids)
}

/// Position that lists a row last in its database.
fn next_row_position(conn: &Connection, database_id: &str) -> Result<i64, AppError> {
    let max: Option<i64> = conn.query_row(
        "SELECT MAX(row_position) FROM notes WHERE database_id = ?1",
        params![database_id],
        |row| row.get(0),
    )?;
    Ok(max.map_or(0, |max| max.saturating_add(1)))
}

/// Writes `ordered` as the manual order `0..n` (only changed rows are written;
/// neither `version` nor `updated_at` change: ordering is not an edit).
fn renumber_rows(conn: &Connection, ordered: &[String]) -> Result<(), AppError> {
    let mut update = conn.prepare_cached(
        "UPDATE notes SET row_position = ?2 WHERE id = ?1 AND row_position <> ?2",
    )?;
    for (position, id) in ordered.iter().enumerate() {
        update.execute(params![id, i64::try_from(position).unwrap_or(i64::MAX)])?;
    }
    Ok(())
}

/// Places row `id` (already a row of `database_id`) next to the anchor and
/// renumbers the database. Returns `false` when the anchor is not one of its rows.
fn place_row(
    conn: &Connection,
    database_id: &str,
    id: &str,
    anchor: &RowAnchor,
) -> Result<bool, AppError> {
    let mut ordered: Vec<String> = row_ids(conn, database_id)?
        .into_iter()
        .filter(|other| other != id)
        .collect();
    let Some(anchor_index) = ordered
        .iter()
        .position(|other| other == anchor.anchor_id.as_str())
    else {
        return Ok(false);
    };
    let index = match anchor.placement {
        NotePlacement::Before => anchor_index,
        NotePlacement::After => anchor_index + 1,
    };
    ordered.insert(index, id.to_owned());
    renumber_rows(conn, &ordered)?;
    Ok(true)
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

/// Why a host cannot take a new database, `None` when it can: the host note
/// must exist and host fewer than `MAX_DATABASES_PER_HOST` databases.
fn host_refusal(conn: &Connection, host: &str) -> Result<Option<CreateDatabaseOutcome>, AppError> {
    let host_exists: Option<i64> = conn
        .query_row("SELECT 1 FROM notes WHERE id = ?1", params![host], |row| {
            row.get(0)
        })
        .optional()?;
    if host_exists.is_none() {
        return Ok(Some(CreateDatabaseOutcome::HostNotFound));
    }
    let existing: i64 = conn.query_row(
        "SELECT COUNT(*) FROM databases WHERE host_note_id = ?1",
        params![host],
        |row| row.get(0),
    )?;
    if usize::try_from(existing).unwrap_or(usize::MAX) >= MAX_DATABASES_PER_HOST {
        return Ok(Some(CreateDatabaseOutcome::LimitReached));
    }
    Ok(None)
}

fn insert_database(conn: &Connection, database: &NewDatabase) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO databases (id, host_note_id, name, schema, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![
            database.id.as_str(),
            database.host_note_id.as_str(),
            database.name.as_str(),
            encode_schema(&database.columns)?,
            database.now
        ],
    )?;
    Ok(())
}

/// A new row note: a child of the database's host, version 1.
struct RowInsert<'a> {
    id: &'a str,
    title: &'a str,
    /// Stored Markdown: a new row is empty, a copy keeps its source's content.
    content: &'a str,
    host: &'a str,
    database_id: &'a str,
    properties: &'a Map<String, Value>,
    row_position: i64,
    icon: Option<&'a str>,
    icon_color: Option<&'a str>,
    created_at: i64,
}

fn insert_row(conn: &Connection, row: &RowInsert<'_>) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO notes (id, title, title_key, content, parent_id, database_id, properties, \
         version, created_at, updated_at, row_position, icon, icon_color) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8, ?9, ?10, ?11)",
        params![
            row.id,
            row.title,
            normalize_link_key(row.title),
            row.content,
            row.host,
            row.database_id,
            encode_properties(row.properties)?,
            row.created_at,
            row.row_position,
            row.icon,
            row.icon_color
        ],
    )?;
    if !row.content.is_empty() {
        write_link_index(conn, row.id, row.content)?;
    }
    Ok(())
}

/// The notes of `ids` that exist, each with its `database_id`.
fn memberships(
    conn: &Connection,
    ids: &[NoteId],
) -> Result<Vec<(NoteId, Option<String>)>, AppError> {
    let mut statement = conn.prepare_cached("SELECT database_id FROM notes WHERE id = ?1")?;
    let mut found = Vec::with_capacity(ids.len());
    for id in ids {
        let membership: Option<Option<String>> = statement
            .query_row(params![id.as_str()], |row| row.get(0))
            .optional()?;
        if let Some(database_id) = membership {
            found.push((id.clone(), database_id));
        }
    }
    Ok(found)
}

/// Creation time of row `index` of `count` rows created together at `now`: one
/// millisecond apart and the last one at `now`, so the creation order (`created_at`,
/// contract §10.5) lists them as given and none is later than a row created after.
fn staggered_created_at(now: i64, index: usize, count: usize) -> i64 {
    let offset = count.saturating_sub(index.saturating_add(1));
    now.saturating_sub(i64::try_from(offset).unwrap_or(i64::MAX))
}

fn read_back_created(conn: &Connection, id: &DatabaseId) -> Result<Database, AppError> {
    load_database(conn, id.as_str())?
        .ok_or_else(|| AppError::internal("The created database could not be read back."))
}

impl DatabaseRepository for SqliteDatabaseRepository {
    fn create(&self, database: NewDatabase) -> Result<CreateDatabaseOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            if let Some(refusal) = host_refusal(&tx, database.host_note_id.as_str())? {
                return Ok(refusal);
            }
            insert_database(&tx, &database)?;
            let created = read_back_created(&tx, &database.id)?;
            tx.commit()?;
            Ok(CreateDatabaseOutcome::Created(Box::new(created)))
        })
    }

    fn create_with_rows(
        &self,
        database: NewDatabase,
        rows: Vec<NewTableRow>,
    ) -> Result<CreateDatabaseOutcome, AppError> {
        self.storage.with_connection(|conn| {
            // Any error below drops the transaction: no database and no row is kept.
            let tx = conn.transaction()?;
            let host = database.host_note_id.as_str();
            if let Some(refusal) = host_refusal(&tx, host)? {
                return Ok(refusal);
            }
            insert_database(&tx, &database)?;
            let count = rows.len();
            for (index, row) in rows.iter().enumerate() {
                let (icon, icon_color) = random_note_icon();
                insert_row(
                    &tx,
                    &RowInsert {
                        id: row.id.as_str(),
                        title: row.title.as_str(),
                        content: "",
                        host,
                        database_id: database.id.as_str(),
                        properties: &row.properties,
                        row_position: i64::try_from(index).unwrap_or(i64::MAX),
                        icon: Some(icon.as_str()),
                        icon_color: Some(icon_color.as_str()),
                        created_at: staggered_created_at(database.now, index, count),
                    },
                )?;
            }
            let created = read_back_created(&tx, &database.id)?;
            tx.commit()?;
            Ok(CreateDatabaseOutcome::Created(Box::new(created)))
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
            let database_id = row.database_id.as_str();
            let (icon, icon_color) = random_note_icon();
            insert_row(
                &tx,
                &RowInsert {
                    id: row.id.as_str(),
                    title: row.title.as_str(),
                    content: "",
                    host: &host,
                    database_id,
                    properties: &Map::new(),
                    row_position: next_row_position(&tx, database_id)?,
                    icon: Some(icon.as_str()),
                    icon_color: Some(icon_color.as_str()),
                    created_at: row.now,
                },
            )?;
            if let Some(anchor) = &row.anchor
                && !place_row(&tx, database_id, row.id.as_str(), anchor)?
            {
                // Dropping the transaction removes the inserted row.
                return Ok(CreateRowOutcome::AnchorNotFound);
            }
            let created = load_note(&tx, row.id.as_str())?;
            tx.commit()?;
            created
                .map(Box::new)
                .map(CreateRowOutcome::Created)
                .ok_or_else(|| AppError::internal("The created row could not be read back."))
        })
    }

    fn reorder_row(
        &self,
        id: &NoteId,
        database_id: &DatabaseId,
        expected_version: i64,
        anchor: &RowAnchor,
    ) -> Result<ReorderRowOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(ReorderRowOutcome::NotFound);
            };
            if current.version != expected_version
                || current.database_id.as_ref() != Some(database_id)
            {
                return Ok(ReorderRowOutcome::VersionMismatch);
            }
            if !place_row(&tx, database_id.as_str(), id.as_str(), anchor)? {
                return Ok(ReorderRowOutcome::AnchorNotFound);
            }
            let reordered = load_note(&tx, id.as_str())?;
            tx.commit()?;
            Ok(reordered
                .map(Box::new)
                .map_or(ReorderRowOutcome::NotFound, ReorderRowOutcome::Reordered))
        })
    }

    fn duplicate_rows(
        &self,
        database_id: &DatabaseId,
        copies: &[RowCopy],
        now: i64,
    ) -> Result<DuplicateRowsOutcome, AppError> {
        self.storage.with_connection(|conn| {
            // Any error or refusal below drops the transaction: no copy is kept.
            let tx = conn.transaction()?;
            let Some(host) = host_of(&tx, database_id.as_str())? else {
                return Ok(DuplicateRowsOutcome::DatabaseNotFound);
            };
            let mut sources = Vec::with_capacity(copies.len());
            for copy in copies {
                let Some(source) = load_note(&tx, copy.source_id.as_str())? else {
                    return Ok(DuplicateRowsOutcome::RowNotFound);
                };
                if source.database_id.as_ref() != Some(database_id) {
                    return Ok(DuplicateRowsOutcome::NotInDatabase);
                }
                sources.push(source);
            }
            let mut ordered = row_ids(&tx, database_id.as_str())?;
            for (copy, source) in copies.iter().zip(&sources) {
                insert_row(
                    &tx,
                    &RowInsert {
                        id: copy.copy_id.as_str(),
                        title: &source.title,
                        content: &source.content,
                        host: &host,
                        database_id: database_id.as_str(),
                        properties: &source.properties,
                        row_position: 0,
                        icon: source.icon.as_deref(),
                        icon_color: source.icon_color.as_deref(),
                        created_at: now,
                    },
                )?;
                let source_index = ordered
                    .iter()
                    .position(|other| other == copy.source_id.as_str())
                    .ok_or_else(|| AppError::internal("A duplicated row left its database."))?;
                ordered.insert(source_index + 1, copy.copy_id.as_str().to_owned());
            }
            renumber_rows(&tx, &ordered)?;
            let mut created = Vec::with_capacity(copies.len());
            for copy in copies {
                created.push(load_note(&tx, copy.copy_id.as_str())?.ok_or_else(|| {
                    AppError::internal("A duplicated row could not be read back.")
                })?);
            }
            tx.commit()?;
            Ok(DuplicateRowsOutcome::Duplicated(created))
        })
    }

    fn delete_rows(
        &self,
        database_id: &DatabaseId,
        ids: &[NoteId],
    ) -> Result<DeleteRowsOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            if host_of(&tx, database_id.as_str())?.is_none() {
                return Ok(DeleteRowsOutcome::DatabaseNotFound);
            }
            let existing = memberships(&tx, ids)?;
            if existing
                .iter()
                .any(|(_, membership)| membership.as_deref() != Some(database_id.as_str()))
            {
                return Ok(DeleteRowsOutcome::NotInDatabase);
            }
            // A meeting hosted by a row (or a note below it) cannot be deleted
            // while it is recording or paused: the whole call is refused.
            for (id, _) in &existing {
                if has_live_meeting_in_note_tree(&tx, id.as_str())? {
                    return Err(live_meeting_in_note_error());
                }
            }
            let mut delete = tx.prepare_cached("DELETE FROM notes WHERE id = ?1")?;
            let mut deleted = Vec::with_capacity(existing.len());
            for (id, _) in existing {
                // A row hosted by an earlier row of this list went with it.
                if delete.execute(params![id.as_str()])? > 0 {
                    deleted.push(id);
                }
            }
            drop(delete);
            tx.commit()?;
            Ok(DeleteRowsOutcome::Deleted(deleted))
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
            // A moved-in row goes last in the target's manual order.
            let row_position = if current.database_id.as_ref() == Some(target) {
                None
            } else {
                Some(next_row_position(&tx, target.as_str())?)
            };
            let changed = tx.execute(
                "UPDATE notes SET parent_id = ?2, database_id = ?3, version = version + 1, \
                 updated_at = ?4, row_position = COALESCE(?6, row_position) \
                 WHERE id = ?1 AND version = ?5",
                params![
                    id.as_str(),
                    host,
                    target.as_str(),
                    now,
                    expected_version,
                    row_position
                ],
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
            let renamed_option = match &change {
                SchemaChange::RenameSelectOption {
                    column_id,
                    from,
                    to,
                } if from != to => Some((column_id.clone(), from.clone(), to.clone())),
                _ => None,
            };
            apply_schema_change(&mut database, change)?;
            if let Some((column_id, from, to)) = renamed_option {
                rename_option_values(&tx, id.as_str(), column_id.as_str(), &from, &to, now)?;
            }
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
            Ok(updated.map_or(SchemaWriteOutcome::NotFound, |database| {
                SchemaWriteOutcome::Updated(Box::new(database))
            }))
        })
    }

    fn update_view(
        &self,
        id: &DatabaseId,
        expected_view_version: i64,
        view: DatabaseView,
    ) -> Result<ViewWriteOutcome, AppError> {
        self.storage.with_connection(|conn| {
            // An error below (a column that no longer exists) rolls the write back.
            let tx = conn.transaction()?;
            let Some(current) = load_database(&tx, id.as_str())? else {
                return Ok(ViewWriteOutcome::NotFound);
            };
            if current.view_version != expected_view_version {
                return Ok(ViewWriteOutcome::VersionMismatch);
            }
            view.validate_against(&current.columns)?;
            let changed = tx.execute(
                "UPDATE databases SET view = ?2, view_version = view_version + 1 \
                 WHERE id = ?1 AND view_version = ?3",
                params![id.as_str(), encode_view(&view)?, expected_view_version],
            )?;
            if changed == 0 {
                return Ok(ViewWriteOutcome::VersionMismatch);
            }
            let updated = load_database(&tx, id.as_str())?;
            tx.commit()?;
            Ok(updated.map_or(ViewWriteOutcome::NotFound, |database| {
                ViewWriteOutcome::Updated(Box::new(database))
            }))
        })
    }

    fn rename_row(
        &self,
        id: &NoteId,
        title: &NoteTitle,
        expected_version: i64,
        now: i64,
    ) -> Result<RenameRowOutcome, AppError> {
        self.storage.with_connection(|conn| {
            let tx = conn.transaction()?;
            let Some(current) = load_note(&tx, id.as_str())? else {
                return Ok(RenameRowOutcome::NotFound);
            };
            if current.database_id.is_none() {
                return Ok(RenameRowOutcome::NotARow);
            }
            let outcome = match apply_update(&tx, id, title, None, expected_version, now)? {
                UpdateNoteOutcome::Updated(note) => RenameRowOutcome::Renamed(note),
                UpdateNoteOutcome::NotFound => RenameRowOutcome::NotFound,
                UpdateNoteOutcome::VersionMismatch => return Ok(RenameRowOutcome::VersionMismatch),
            };
            tx.commit()?;
            Ok(outcome)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn text_column() -> Column {
        Column {
            id: ColumnId::generate(),
            name: BoundedName::from_stored("Notes".into()),
            column_type: ColumnType::Text,
            options: Vec::new(),
        }
    }

    #[test]
    fn a_legacy_view_without_column_widths_still_decodes() {
        let column = text_column();
        let raw = json!({
            "hiddenColumnIds": [column.id.as_str()],
            "sort": { "key": "title", "direction": "ascending" }
        })
        .to_string();
        let view = decode_view(&raw, std::slice::from_ref(&column));
        assert_eq!(view.hidden_column_ids, vec![column.id.clone()]);
        assert!(view.sort.is_some());
        assert!(view.column_widths.is_empty());
        assert_eq!(decode_view("{}", &[]), DatabaseView::default());
        let encoded: Value =
            serde_json::from_str(&encode_view(&view).expect("encode")).expect("json");
        let original: Value = serde_json::from_str(&raw).expect("json");
        assert_eq!(
            encoded, original,
            "a view without widths is stored exactly as before"
        );
    }

    #[test]
    fn column_widths_round_trip_and_unreadable_entries_are_dropped() {
        let kept = text_column();
        let gone = ColumnId::generate();
        let raw = json!({
            "hiddenColumnIds": [],
            "columnWidths": {
                "title": 320,
                (kept.id.as_str()): 180,
                (gone.as_str()): 200,
                "createdAt": 200,
                "not-a-key": 200
            }
        })
        .to_string();
        let view = decode_view(&raw, std::slice::from_ref(&kept));
        let mut widths: Vec<(String, u32)> = view
            .column_widths
            .iter()
            .map(|width| (width.key.as_str().to_owned(), width.width))
            .collect();
        widths.sort();
        let mut expected = vec![
            ("title".to_owned(), 320),
            (kept.id.as_str().to_owned(), 180),
        ];
        expected.sort();
        assert_eq!(widths, expected);
        let encoded = encode_view(&view).expect("encode");
        assert_eq!(decode_view(&encoded, std::slice::from_ref(&kept)), view);

        let out_of_range = json!({ "columnWidths": { "title": 10, (kept.id.as_str()): 180.5 } });
        assert!(
            decode_view(&out_of_range.to_string(), std::slice::from_ref(&kept))
                .column_widths
                .is_empty()
        );
        let not_a_map = json!({ "columnWidths": [320] }).to_string();
        assert!(decode_view(&not_a_map, &[]).column_widths.is_empty());
    }
}
