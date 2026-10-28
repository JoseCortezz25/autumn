//! SQLite adapter storing the theme preference in `settings`.

use crate::features::theme::ports::ThemePreferenceStore;
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{OptionalExtension, params};
use std::sync::Arc;

const THEME_KEY: &str = "theme";

pub struct SqliteThemePreferenceStore {
    database: Arc<Database>,
}

impl SqliteThemePreferenceStore {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

impl ThemePreferenceStore for SqliteThemePreferenceStore {
    fn load(&self) -> Result<Option<String>, AppError> {
        self.database.with_connection(|conn| {
            Ok(conn
                .query_row(
                    "SELECT value FROM settings WHERE key = ?1",
                    params![THEME_KEY],
                    |row| row.get(0),
                )
                .optional()?)
        })
    }

    fn save(&self, value: &str) -> Result<(), AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            tx.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2) \
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                params![THEME_KEY, value],
            )?;
            tx.commit()?;
            Ok(())
        })
    }
}
