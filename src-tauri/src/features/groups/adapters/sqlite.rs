//! SQLite adapter for `GroupRepository`. Row types stay private to this module.

use crate::features::groups::domain::{Group, GroupId, GroupName, MAX_GROUPS};
use crate::features::groups::ports::{
    CreateGroupOutcome, GroupRepository, RenameGroupOutcome, ReorderGroupsOutcome,
};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{Connection, Row, params};
use std::collections::HashSet;
use std::sync::Arc;

pub struct SqliteGroupRepository {
    database: Arc<Database>,
}

impl SqliteGroupRepository {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

struct GroupRow {
    id: String,
    name: String,
    position: i64,
    created_at: i64,
    updated_at: i64,
}

impl GroupRow {
    const COLUMNS: &'static str = "id, name, position, created_at, updated_at";

    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            name: row.get(1)?,
            position: row.get(2)?,
            created_at: row.get(3)?,
            updated_at: row.get(4)?,
        })
    }

    fn into_domain(self) -> Group {
        Group {
            id: GroupId::from_stored(self.id),
            name: self.name,
            position: self.position,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

fn load_all(conn: &Connection) -> Result<Vec<Group>, AppError> {
    let sql = format!(
        "SELECT {} FROM groups ORDER BY position ASC, created_at ASC",
        GroupRow::COLUMNS
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], GroupRow::from_row)?;
    let mut groups = Vec::new();
    for row in rows {
        groups.push(row?.into_domain());
    }
    Ok(groups)
}

fn load_one(conn: &Connection, id: &str) -> Result<Option<Group>, AppError> {
    let sql = format!("SELECT {} FROM groups WHERE id = ?1", GroupRow::COLUMNS);
    let mut statement = conn.prepare(&sql)?;
    let mut rows = statement.query_map(params![id], GroupRow::from_row)?;
    match rows.next() {
        Some(row) => Ok(Some(row?.into_domain())),
        None => Ok(None),
    }
}

fn name_taken(
    conn: &Connection,
    name: &GroupName,
    except_id: Option<&str>,
) -> Result<bool, AppError> {
    let key = name.uniqueness_key();
    let mut statement = conn.prepare("SELECT id, name FROM groups")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (id, existing) = row?;
        if Some(id.as_str()) != except_id && existing.to_lowercase() == key {
            return Ok(true);
        }
    }
    Ok(false)
}

impl GroupRepository for SqliteGroupRepository {
    fn list(&self) -> Result<Vec<Group>, AppError> {
        self.database.with_connection(|conn| load_all(conn))
    }

    fn create(&self, name: &GroupName, now: i64) -> Result<CreateGroupOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let count: i64 = tx.query_row("SELECT COUNT(*) FROM groups", [], |r| r.get(0))?;
            if usize::try_from(count).unwrap_or(usize::MAX) >= MAX_GROUPS {
                return Ok(CreateGroupOutcome::LimitReached);
            }
            if name_taken(&tx, name, None)? {
                return Ok(CreateGroupOutcome::NameTaken);
            }
            let position: i64 = tx.query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM groups",
                [],
                |r| r.get(0),
            )?;
            let id = GroupId::generate();
            tx.execute(
                "INSERT INTO groups (id, name, position, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                params![id.as_str(), name.as_str(), position, now],
            )?;
            tx.commit()?;
            Ok(CreateGroupOutcome::Created(Group {
                id,
                name: name.as_str().to_owned(),
                position,
                created_at: now,
                updated_at: now,
            }))
        })
    }

    fn rename(
        &self,
        id: &GroupId,
        name: &GroupName,
        now: i64,
    ) -> Result<RenameGroupOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if load_one(&tx, id.as_str())?.is_none() {
                return Ok(RenameGroupOutcome::NotFound);
            }
            if name_taken(&tx, name, Some(id.as_str()))? {
                return Ok(RenameGroupOutcome::NameTaken);
            }
            tx.execute(
                "UPDATE groups SET name = ?2, updated_at = ?3 WHERE id = ?1",
                params![id.as_str(), name.as_str(), now],
            )?;
            let group = load_one(&tx, id.as_str())?;
            tx.commit()?;
            Ok(group.map_or(RenameGroupOutcome::NotFound, RenameGroupOutcome::Renamed))
        })
    }

    fn delete(&self, id: &GroupId) -> Result<bool, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let affected = tx.execute("DELETE FROM groups WHERE id = ?1", params![id.as_str()])?;
            tx.commit()?;
            Ok(affected > 0)
        })
    }

    fn reorder(&self, ordered_ids: &[GroupId], now: i64) -> Result<ReorderGroupsOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            let existing: HashSet<String> = load_all(&tx)?
                .into_iter()
                .map(|group| group.id.as_str().to_owned())
                .collect();
            let requested: HashSet<String> = ordered_ids
                .iter()
                .map(|id| id.as_str().to_owned())
                .collect();
            if requested.len() != ordered_ids.len() || requested != existing {
                return Ok(ReorderGroupsOutcome::SetMismatch);
            }
            for (position, id) in ordered_ids.iter().enumerate() {
                tx.execute(
                    "UPDATE groups SET position = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id.as_str(), position as i64, now],
                )?;
            }
            let groups = load_all(&tx)?;
            tx.commit()?;
            Ok(ReorderGroupsOutcome::Reordered(groups))
        })
    }
}
