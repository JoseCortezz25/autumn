//! SQLite adapter storing user preferences in `settings`.

use crate::features::theme::ports::{PreferenceKey, PreferenceStore};
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{OptionalExtension, params};
use std::sync::Arc;

pub struct SqlitePreferenceStore {
    database: Arc<Database>,
}

impl SqlitePreferenceStore {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

impl PreferenceStore for SqlitePreferenceStore {
    fn load(&self, key: PreferenceKey) -> Result<Option<String>, AppError> {
        self.database.with_connection(|conn| {
            Ok(conn
                .query_row(
                    "SELECT value FROM settings WHERE key = ?1",
                    params![key.as_str()],
                    |row| row.get(0),
                )
                .optional()?)
        })
    }

    fn save(&self, key: PreferenceKey, value: &str) -> Result<(), AppError> {
        self.save_many(&[(key, value)])
    }

    fn save_many(&self, entries: &[(PreferenceKey, &str)]) -> Result<(), AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            for (key, value) in entries {
                tx.execute(
                    "INSERT INTO settings (key, value) VALUES (?1, ?2) \
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                    params![key.as_str(), value],
                )?;
            }
            tx.commit()?;
            Ok(())
        })
    }
}
