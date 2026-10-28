//! Versioned schema migrations tracked with `PRAGMA user_version`.

use crate::ipc::error::AppError;
use rusqlite::Connection;

/// Ordered migrations; index `i` upgrades the schema from version `i` to `i + 1`.
const MIGRATIONS: &[&str] = &[include_str!("v001_initial.sql")];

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
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let target = index as i64 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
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

    #[test]
    fn newer_schema_is_rejected() {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("set version");
        assert!(apply_migrations(&mut conn).is_err());
    }
}
