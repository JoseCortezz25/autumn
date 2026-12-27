//! Background detection of writes committed by other processes (MCP server).

use super::Database;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

pub const POLL_INTERVAL: Duration = Duration::from_secs(1);

/// Tracks the last observed `data_version` and reports transitions.
pub struct ChangeDetector {
    last_version: Option<i64>,
}

impl ChangeDetector {
    pub fn new() -> Self {
        Self { last_version: None }
    }

    /// Returns `true` when `version` differs from the previous observation.
    /// The first observation only establishes the baseline.
    pub fn observe(&mut self, version: i64) -> bool {
        let changed = self.last_version.is_some_and(|last| last != version);
        self.last_version = Some(version);
        changed
    }
}

/// Spawns a detached thread that polls `PRAGMA data_version` on the app
/// connection every `POLL_INTERVAL` and calls `on_external_change` when another
/// connection committed. Each poll holds the lock only for one PRAGMA.
pub fn spawn_change_watcher<F>(database: Arc<Database>, on_external_change: F)
where
    F: Fn() + Send + 'static,
{
    let spawn_result = thread::Builder::new()
        .name("autumn-change-watcher".into())
        .spawn(move || {
            let mut detector = ChangeDetector::new();
            loop {
                match database.data_version() {
                    Ok(version) => {
                        if detector.observe(version) {
                            on_external_change();
                        }
                    }
                    Err(error) => eprintln!("[autumn] change watcher poll failed: {error}"),
                }
                thread::sleep(POLL_INTERVAL);
            }
        });
    if let Err(error) = spawn_result {
        eprintln!("[autumn] change watcher could not start: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detector_reports_only_transitions_after_baseline() {
        let mut detector = ChangeDetector::new();
        assert!(!detector.observe(3));
        assert!(!detector.observe(3));
        assert!(detector.observe(4));
        assert!(!detector.observe(4));
    }

    /// The watcher reports a commit made by another connection to the same
    /// file (the MCP process in production) after the app connection served
    /// its usual reads, and the app connection then reads the new content.
    #[test]
    fn watcher_reports_commits_from_another_connection() {
        use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
        use crate::features::notes::domain::{MarkdownContent, NoteTitle};
        use crate::features::notes::ports::{CreateNoteOutcome, NewNote, NoteRepository};
        use crate::persistence::test_support::TempDbPath;
        use rusqlite::{Connection, params};
        use std::sync::mpsc;

        let path = TempDbPath::new();
        let database = Arc::new(Database::open(&path.0).expect("open"));
        let repository = SqliteNoteRepository::new(database.clone());
        let CreateNoteOutcome::Created(note) = repository
            .create(NewNote {
                title: NoteTitle::parse("Watched").expect("title"),
                content: MarkdownContent::parse("before".into()).expect("content"),
                group_id: None,
                parent_id: None,
                page_marker: Default::default(),
                icon: None,
                icon_color: None,
                now: 1,
            })
            .expect("create")
        else {
            panic!("the note has no group, so it must be created");
        };
        repository.list().expect("list");
        repository.get(&note.id).expect("get");

        let (sender, receiver) = mpsc::channel();
        spawn_change_watcher(database.clone(), move || {
            let _ = sender.send(());
        });
        // Let the first poll establish the baseline.
        thread::sleep(POLL_INTERVAL + Duration::from_millis(200));

        let other = Connection::open(&path.0).expect("open other");
        other
            .execute(
                "UPDATE notes SET content = 'after', version = version + 1 WHERE id = ?1",
                params![note.id.as_str()],
            )
            .expect("external write");

        assert!(
            receiver.recv_timeout(POLL_INTERVAL * 3).is_ok(),
            "the watcher must report the external commit"
        );
        let seen = repository.get(&note.id).expect("get").expect("note");
        assert_eq!(seen.content, "after");
        assert_eq!(seen.version, 2);
    }
}
