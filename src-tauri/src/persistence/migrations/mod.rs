//! Versioned schema migrations tracked with `PRAGMA user_version`.

use crate::features::notes::adapters::sqlite::backfill_link_index;
use crate::ipc::error::AppError;
use rusqlite::{Connection, Transaction};

/// Rust step run after a migration's SQL, inside its transaction.
type AfterSql = fn(&Transaction<'_>) -> Result<(), AppError>;

/// One schema step: SQL, then optional Rust code in the SAME transaction
/// (for data the SQL cannot compute, e.g. Unicode-aware normalization).
struct Migration {
    sql: &'static str,
    after_sql: Option<AfterSql>,
}

/// Ordered migrations; index `i` upgrades the schema from version `i` to `i + 1`.
const MIGRATIONS: &[Migration] = &[
    Migration {
        sql: include_str!("v001_initial.sql"),
        after_sql: None,
    },
    Migration {
        sql: include_str!("v002_note_links.sql"),
        after_sql: Some(backfill_link_index),
    },
];

/// Schema version this build expects. The MCP process must refuse to run on mismatch.
pub const SCHEMA_VERSION: i64 = MIGRATIONS.len() as i64;

pub fn current_version(conn: &Connection) -> Result<i64, AppError> {
    Ok(conn.query_row("PRAGMA user_version", [], |row| row.get(0))?)
}

/// Applies every pending migration, each inside its own transaction.
pub fn apply_migrations(conn: &mut Connection) -> Result<(), AppError> {
    let current = current_version(conn)?;
    if current > SCHEMA_VERSION {
        return Err(AppError::storage(
            "The database was created by a newer version of notacion.",
        ));
    }
    for (index, migration) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let target = index as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        if let Some(after_sql) = migration.after_sql {
            after_sql(&tx)?;
        }
        tx.pragma_update(None, "user_version", target)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_bring_fresh_database_to_latest_version() {
        let mut conn = Connection::open_in_memory().expect("open");
        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
        // Idempotent on re-run.
        apply_migrations(&mut conn).expect("migrate again");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);
    }

    fn apply_first(conn: &mut Connection, count: usize) {
        for (index, migration) in MIGRATIONS.iter().take(count).enumerate() {
            conn.execute_batch(migration.sql).expect("sql");
            conn.pragma_update(None, "user_version", index as i64 + 1)
                .expect("version");
        }
    }

    #[test]
    fn v1_database_is_migrated_and_backfilled() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "foreign_keys", true).expect("fk");
        apply_first(&mut conn, 1);
        let notes = [
            (
                "11111111-1111-4111-8111-111111111111",
                " Alpha ",
                "see [[Beta]] and [[ghost|G]]",
                1,
            ),
            (
                "22222222-2222-4222-8222-222222222222",
                "BETA",
                "`[[Alpha]]` then [[alpha]]",
                2,
            ),
        ];
        for (id, title, content, at) in notes {
            conn.execute(
                "INSERT INTO notes (id, title, content, version, created_at, updated_at) \
                 VALUES (?1, ?2, ?3, 3, ?4, ?4)",
                rusqlite::params![id, title, content, at],
            )
            .expect("insert v1 note");
        }

        apply_migrations(&mut conn).expect("migrate");
        assert_eq!(current_version(&conn).expect("version"), SCHEMA_VERSION);

        let keys: Vec<String> = conn
            .prepare("SELECT title_key FROM notes ORDER BY created_at")
            .expect("prepare")
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert_eq!(keys, vec!["alpha", "beta"]);

        let links: Vec<(String, i64, String, String, Option<String>)> = conn
            .prepare(
                "SELECT source_note_id, position, target_title, target_key, alias \
                 FROM note_links ORDER BY source_note_id, position",
            )
            .expect("prepare")
            .query_map([], |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            })
            .expect("query")
            .collect::<Result<_, _>>()
            .expect("rows");
        assert_eq!(
            links,
            vec![
                (notes[0].0.into(), 0, "Beta".into(), "beta".into(), None),
                (
                    notes[0].0.into(),
                    1,
                    "ghost".into(),
                    "ghost".into(),
                    Some("G".into())
                ),
                (notes[1].0.into(), 0, "alpha".into(), "alpha".into(), None),
            ]
        );
        // Backfill never touches content, version or timestamps.
        let (version, content): (i64, String) = conn
            .query_row(
                "SELECT version, content FROM notes WHERE id = ?1",
                [notes[1].0],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("note");
        assert_eq!((version, content.as_str()), (3, notes[1].2));
    }

    #[test]
    fn newer_schema_is_rejected() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("set version");
        assert!(apply_migrations(&mut conn).is_err());
    }
}
