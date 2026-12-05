//! SQLite connection setup, migrations, and external-change detection.

pub mod change_watcher;
pub mod migrations;

use crate::ipc::error::AppError;
use rusqlite::Connection;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// File name of the database inside the Tauri app-data directory.
pub const DATABASE_FILE_NAME: &str = "autumn.db";

/// File name older builds used. Renamed once at startup so updating the app
/// keeps the user's notes (`app_state::adopt_legacy_database`).
pub const LEGACY_DATABASE_FILE_NAME: &str = "notacion.db";

pub(crate) const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

/// Owns the app's single SQLite connection. Every access takes the lock inside
/// a blocking task and releases it before returning (never across `.await`).
pub struct Database {
    connection: Mutex<Connection>,
}

impl Database {
    /// Opens (or creates) the database file, applies pragmas and migrations.
    pub fn open(path: &Path) -> Result<Self, AppError> {
        let mut connection = Connection::open(path)?;
        configure(&connection, true)?;
        migrations::apply_migrations(&mut connection)?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    /// In-memory database for tests.
    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, AppError> {
        let mut connection = Connection::open_in_memory()?;
        configure(&connection, false)?;
        migrations::apply_migrations(&mut connection)?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, AppError> {
        self.connection
            .lock()
            .map_err(|_| AppError::internal("The database connection is unavailable."))
    }

    /// Runs `operation` with exclusive access to the connection.
    pub fn with_connection<T>(
        &self,
        operation: impl FnOnce(&mut Connection) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let mut guard = self.lock()?;
        operation(&mut guard)
    }

    /// `PRAGMA data_version` on the app connection. It changes only when a
    /// DIFFERENT connection (e.g. the MCP process) commits, never for our own
    /// commits, so it detects external writes without self-notification loops.
    pub fn data_version(&self) -> Result<i64, AppError> {
        self.with_connection(|conn| Ok(conn.query_row("PRAGMA data_version", [], |r| r.get(0))?))
    }
}

fn configure(connection: &Connection, use_wal: bool) -> Result<(), AppError> {
    connection.busy_timeout(BUSY_TIMEOUT)?;
    connection.pragma_update(None, "foreign_keys", true)?;
    if use_wal {
        let mode: String =
            connection.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            return Err(AppError::storage("The database could not enable WAL mode."));
        }
        connection.pragma_update(None, "synchronous", "NORMAL")?;
    }
    Ok(())
}

/// Current wall-clock time as Unix milliseconds.
pub fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| i64::try_from(duration.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

#[cfg(test)]
pub(crate) mod test_support {
    use std::path::PathBuf;

    /// Unique temp-file path, removed (with WAL side files) on drop.
    pub struct TempDbPath(pub PathBuf);

    impl TempDbPath {
        pub fn new() -> Self {
            let name = format!("autumn-test-{}.db", uuid::Uuid::new_v4());
            Self(std::env::temp_dir().join(name))
        }
    }

    impl Drop for TempDbPath {
        fn drop(&mut self) {
            for suffix in ["", "-wal", "-shm"] {
                let mut path = self.0.clone().into_os_string();
                path.push(suffix);
                let _ = std::fs::remove_file(PathBuf::from(path));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::TempDbPath;
    use super::*;

    #[test]
    fn open_enables_wal_and_foreign_keys() {
        let path = TempDbPath::new();
        let db = Database::open(&path.0).expect("open");
        db.with_connection(|conn| {
            let mode: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0))?;
            let fk: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0))?;
            assert_eq!(mode.to_lowercase(), "wal");
            assert_eq!(fk, 1);
            Ok(())
        })
        .expect("pragmas");
    }

    /// Verifies the SQLite semantics the change watcher relies on: a
    /// connection's `data_version` ignores its own commits and changes after
    /// another connection commits.
    #[test]
    fn data_version_changes_only_for_other_connections_commits() {
        let path = TempDbPath::new();
        let db = Database::open(&path.0).expect("open");
        let initial = db.data_version().expect("version");

        db.with_connection(|conn| {
            conn.execute("INSERT INTO settings (key, value) VALUES ('a', '1')", [])?;
            Ok(())
        })
        .expect("own write");
        assert_eq!(db.data_version().expect("version"), initial);

        let other = Connection::open(&path.0).expect("open other");
        other
            .execute("INSERT INTO settings (key, value) VALUES ('b', '2')", [])
            .expect("external write");
        assert_ne!(db.data_version().expect("version"), initial);
    }
}
