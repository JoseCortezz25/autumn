//! Long-lived managed state and startup bootstrap.

use crate::features::databases::adapters::sqlite::SqliteDatabaseRepository;
use crate::features::export::pdf_session::PdfExportSessions;
use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
use crate::features::images::adapters::sqlite::SqliteImageStore;
use crate::features::link_previews::LINK_PREVIEWS_DIR_NAME;
use crate::features::link_previews::adapters::disk_cache::DiskPreviewCache;
use crate::features::link_previews::adapters::http_fetcher::HttpPageFetcher;
use crate::features::link_previews::domain::SUCCESS_TTL_SECS;
use crate::features::link_previews::ports::PreviewCache;
use crate::features::link_previews::service::LinkPreviewService;
use crate::features::meetings::adapters::sqlite::SqliteMeetingRepository;
use crate::features::meetings::adapters::system_trash::SystemTrash;
use crate::features::meetings::recording::{MeetingRecorder, RECORDINGS_DIR_NAME};
use crate::features::meetings::service as meeting_service;
use crate::features::notes::NOTES_CHANGED_EVENT;
use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
use crate::features::notes::dto::{NotesChangeSource, NotesChangedPayload};
use crate::features::theme::adapters::sqlite::SqlitePreferenceStore;
use crate::features::transcription::adapters::hardware::detect_hardware;
use crate::features::transcription::adapters::model_files::ModelFiles;
use crate::features::transcription::adapters::sqlite::SqliteTranscriptionRepository;
use crate::features::transcription::adapters::wav_audio::load_whisper_audio;
use crate::features::transcription::adapters::whisper_engine::WhisperEngine;
use crate::features::transcription::service as transcription_service;
use crate::features::transcription::worker::{TranscriptionDeps, TranscriptionWorker};
use crate::persistence::{DATABASE_FILE_NAME, Database, LEGACY_DATABASE_FILE_NAME, change_watcher};
use std::sync::Arc;
use tauri::{App, Emitter, Manager};

/// Folder under the app-data directory that holds downloaded Whisper models.
pub const MODELS_DIR_NAME: &str = "models";

/// Label of the only window allowed to use the app's commands and image scheme.
pub const MAIN_WINDOW_LABEL: &str = "main";

pub struct AppState {
    database: Arc<Database>,
    meeting_recorder: Arc<MeetingRecorder>,
    transcription_worker: Arc<TranscriptionWorker>,
    /// The PDF export in progress (in memory only; its own lock).
    pdf_export_sessions: Arc<PdfExportSessions>,
    /// Link chip previews (their own locks and on-disk cache).
    link_previews: Arc<LinkPreviewService>,
    /// The on-disk preview cache, read by the `autumn-favicon` scheme.
    preview_cache: Arc<dyn PreviewCache>,
}

/// The link preview use case and the cache it shares with the favicon scheme.
pub struct LinkPreviewState {
    pub service: LinkPreviewService,
    pub cache: Arc<dyn PreviewCache>,
}

impl AppState {
    pub fn new(
        database: Arc<Database>,
        meeting_recorder: Arc<MeetingRecorder>,
        transcription_worker: TranscriptionWorker,
        link_previews: LinkPreviewState,
    ) -> Self {
        Self {
            database,
            meeting_recorder,
            transcription_worker: Arc::new(transcription_worker),
            pdf_export_sessions: Arc::new(PdfExportSessions::default()),
            link_previews: Arc::new(link_previews.service),
            preview_cache: link_previews.cache,
        }
    }

    pub fn link_previews(&self) -> Arc<LinkPreviewService> {
        self.link_previews.clone()
    }

    pub fn preview_cache(&self) -> Arc<dyn PreviewCache> {
        self.preview_cache.clone()
    }

    pub fn pdf_export_sessions(&self) -> Arc<PdfExportSessions> {
        self.pdf_export_sessions.clone()
    }

    pub fn transcription_repository(&self) -> SqliteTranscriptionRepository {
        SqliteTranscriptionRepository::new(self.database.clone())
    }

    pub fn transcription_worker(&self) -> Arc<TranscriptionWorker> {
        self.transcription_worker.clone()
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

    pub fn meeting_recorder(&self) -> Arc<MeetingRecorder> {
        self.meeting_recorder.clone()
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

/// Renames the database older builds wrote (`notacion.db`) to `autumn.db`, with
/// its WAL side files, so updating the app keeps the user's notes. Runs before
/// the database is opened and never overwrites an existing `autumn.db`.
fn adopt_legacy_database(data_dir: &std::path::Path) {
    if data_dir.join(DATABASE_FILE_NAME).exists() {
        return;
    }
    for suffix in ["", "-wal", "-shm"] {
        let legacy = data_dir.join(format!("{LEGACY_DATABASE_FILE_NAME}{suffix}"));
        if !legacy.exists() {
            continue;
        }
        let destination = data_dir.join(format!("{DATABASE_FILE_NAME}{suffix}"));
        if let Err(error) = std::fs::rename(&legacy, &destination) {
            eprintln!(
                "[autumn] could not rename {} to {}: {error}",
                legacy.display(),
                destination.display()
            );
            return;
        }
    }
}

/// Opens the database in the app-data directory, registers state, and starts
/// the external-change watcher. Failing here aborts startup.
pub fn initialize(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    adopt_legacy_database(&data_dir);
    let database = Arc::new(Database::open(&data_dir.join(DATABASE_FILE_NAME))?);
    // A recording left behind by a crash can no longer be running: end it now.
    if let Err(error) =
        meeting_service::end_interrupted_recordings(&SqliteMeetingRepository::new(database.clone()))
    {
        eprintln!("[autumn] could not end interrupted recordings: {error}");
    }

    let handle = app.handle().clone();
    change_watcher::spawn_change_watcher(database.clone(), move || {
        let payload = NotesChangedPayload {
            source: NotesChangeSource::External,
        };
        if let Err(error) = handle.emit_to(MAIN_WINDOW_LABEL, NOTES_CHANGED_EVENT, payload) {
            eprintln!("[autumn] failed to emit {NOTES_CHANGED_EVENT}: {error}");
        }
    });

    let recorder = Arc::new(MeetingRecorder::new(data_dir.join(RECORDINGS_DIR_NAME)));
    spawn_recordings_sweep(
        SqliteMeetingRepository::new(database.clone()),
        recorder.clone(),
    );
    let recordings_dir = data_dir.join(RECORDINGS_DIR_NAME);
    let transcription_repository = Arc::new(SqliteTranscriptionRepository::new(database.clone()));
    let worker = TranscriptionWorker::spawn(TranscriptionDeps {
        repository: transcription_repository.clone(),
        engine: Arc::new(WhisperEngine),
        models: Arc::new(ModelFiles::new(data_dir.join(MODELS_DIR_NAME))),
        load_audio: Arc::new(|path: &std::path::Path| load_whisper_audio(path)),
        hardware: detect_hardware(),
        recordings_dir,
    });
    // Jobs that were running when the app stopped start over; the worker then runs them.
    if let Err(error) =
        transcription_service::recover_interrupted_jobs(transcription_repository.as_ref(), &worker)
    {
        eprintln!("[autumn] could not recover transcriptions: {error}");
    }
    worker.wake();
    // Link previews are disposable: without a cache directory they go under
    // the app-data directory instead of stopping the app.
    let cache_root = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| data_dir.join("cache"));
    let link_previews = link_preview_state(cache_root.join(LINK_PREVIEWS_DIR_NAME));
    app.manage(AppState::new(database, recorder, worker, link_previews));
    Ok(())
}

/// Moves the recording files of meetings deleted elsewhere (MCP) or whose
/// removal failed to the Trash, on its own thread: moving files to the Trash
/// can be slow, so it never delays the window, and a failure is only logged.
fn spawn_recordings_sweep(repository: SqliteMeetingRepository, recorder: Arc<MeetingRecorder>) {
    let spawned = std::thread::Builder::new()
        .name("recordings-sweep".to_owned())
        .spawn(move || {
            match meeting_service::sweep_orphan_recordings(
                &repository,
                &recorder,
                &SystemTrash::new(),
            ) {
                Ok(0) => {}
                Ok(count) => eprintln!(
                    "[autumn] moved {count} recording files of deleted meetings to the Trash"
                ),
                Err(error) => {
                    eprintln!("[autumn] could not sweep the recordings folder: {error}")
                }
            }
        });
    if let Err(error) = spawned {
        eprintln!("[autumn] could not start the recordings sweep: {error:?}");
    }
}

/// The link preview service over the network and an on-disk cache in
/// `cache_dir` (created on the first write). Stale cache files are pruned
/// in the background.
fn link_preview_state(cache_dir: std::path::PathBuf) -> LinkPreviewState {
    let disk_cache = Arc::new(DiskPreviewCache::new(cache_dir));
    let pruned = disk_cache.clone();
    std::thread::spawn(move || {
        pruned.prune(std::time::Duration::from_secs(SUCCESS_TTL_SECS));
    });
    let cache: Arc<dyn PreviewCache> = disk_cache;
    LinkPreviewState {
        service: LinkPreviewService::new(Arc::new(HttpPageFetcher::new()), cache.clone()),
        cache,
    }
}
