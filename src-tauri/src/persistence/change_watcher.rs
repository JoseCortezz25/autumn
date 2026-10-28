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
        .name("notacion-change-watcher".into())
        .spawn(move || {
            let mut detector = ChangeDetector::new();
            loop {
                match database.data_version() {
                    Ok(version) => {
                        if detector.observe(version) {
                            on_external_change();
                        }
                    }
                    Err(error) => eprintln!("[notacion] change watcher poll failed: {error}"),
                }
                thread::sleep(POLL_INTERVAL);
            }
        });
    if let Err(error) = spawn_result {
        eprintln!("[notacion] change watcher could not start: {error}");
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
}
