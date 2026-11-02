//! Long-lived managed state and startup bootstrap.

use crate::features::databases::adapters::sqlite::SqliteDatabaseRepository;
use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
use crate::features::images::adapters::sqlite::SqliteImageStore;
use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
use crate::features::notes::NOTES_CHANGED_EVENT;
use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
use crate::features::notes::dto::{NotesChangeSource, NotesChangedPayload};
use crate::features::theme::adapters::sqlite::SqlitePreferenceStore;
use crate::persistence::{DATABASE_FILE_NAME, Database, change_watcher};
use std::sync::Arc;
use tauri::{App, Emitter, Manager};

/// Label of the only window allowed to use the app's commands and image scheme.
pub const MAIN_WINDOW_LABEL: &str = "main";

pub struct AppState {
    database: Arc<Database>,
}

impl AppState {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }

    pub fn note_repository(&self) -> SqliteNoteRepository {
        SqliteNoteRepository::new(self.database.clone())
    }

    pub fn database_repository(&self) -> SqliteDatabaseRepository {
        SqliteDatabaseRepository::new(self.database.clone())
    }

    pub fn meeting_repository(&self) -> SqliteMeetingRepository {
        SqliteMeetingRepository::new(self.database.clone())
    }

    pub fn group_repository(&self) -> SqliteGroupRepository {
        SqliteGroupRepository::new(self.database.clone())
    }

    pub fn image_store(&self) -> SqliteImageStore {
        SqliteImageStore::new(self.database.clone())
    }

    pub fn preference_store(&self) -> SqlitePreferenceStore {
        SqlitePreferenceStore::new(self.database.clone())
    }
}

/// Opens the database in the app-data directory, registers state, and starts
/// the external-change watcher. Failing here aborts startup.
pub fn initialize(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    let database = Arc::new(Database::open(&data_dir.join(DATABASE_FILE_NAME))?);

    let handle = app.handle().clone();
    change_watcher::spawn_change_watcher(database.clone(), move || {
        let payload = NotesChangedPayload {
            source: NotesChangeSource::External,
        };
        if let Err(error) = handle.emit_to(MAIN_WINDOW_LABEL, NOTES_CHANGED_EVENT, payload) {
            eprintln!("[notacion] failed to emit {NOTES_CHANGED_EVENT}: {error}");
        }
    });

    app.manage(AppState::new(database));
    Ok(())
}
