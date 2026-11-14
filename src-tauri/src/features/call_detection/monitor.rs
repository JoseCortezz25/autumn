//! Background polling of microphone activity. One thread reads the detector
//! every `POLL_INTERVAL`, feeds the prompt rules, and shows or hides the
//! prompt window. The rules sit behind a short-lived mutex shared with the
//! prompt commands ("Record", "Not now"); no lock is held across window or
//! detector calls.

use super::adapters::platform_detector;
use super::domain::{CallApp, call_apps};
use super::ports::CallDetector;
use super::prompt_rules::{PromptAction, PromptRules};
use super::prompt_window;
use crate::app_state::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// Cheap enough to poll: a handful of Core Audio property reads.
pub const POLL_INTERVAL: Duration = Duration::from_millis(1_500);

/// Shared state of call detection, managed by Tauri.
pub struct CallDetectionMonitor {
    is_enabled: AtomicBool,
    rules: Mutex<PromptRules>,
}

impl CallDetectionMonitor {
    pub fn new(is_enabled: bool) -> Self {
        Self {
            is_enabled: AtomicBool::new(is_enabled),
            rules: Mutex::new(PromptRules::new()),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.is_enabled.load(Ordering::Relaxed)
    }

    /// Mirrors the persisted preference. Turning detection off forgets every
    /// app; returns true when a visible prompt must be hidden.
    pub fn set_enabled(&self, is_enabled: bool) -> bool {
        self.is_enabled.store(is_enabled, Ordering::Relaxed);
        if is_enabled {
            return false;
        }
        self.with_rules(PromptRules::reset).unwrap_or(false)
    }

    /// "Record": takes the prompted app, if a prompt is visible.
    pub fn accept(&self) -> Option<CallApp> {
        self.with_rules(PromptRules::accept).flatten()
    }

    /// "Not now": takes the prompted app, if a prompt is visible.
    pub fn dismiss(&self) -> Option<CallApp> {
        self.with_rules(PromptRules::dismiss).flatten()
    }

    fn step(&self, apps: &[CallApp], is_recording: bool, now_ms: u64) -> Option<PromptAction> {
        self.with_rules(|rules| rules.step(apps, is_recording, now_ms))
            .flatten()
    }

    fn with_rules<T>(&self, operation: impl FnOnce(&mut PromptRules) -> T) -> Option<T> {
        let mut rules = self.rules.lock().ok()?;
        Some(operation(&mut rules))
    }
}

/// Starts the polling thread for the life of the app.
pub fn spawn_monitor(app: AppHandle, monitor: Arc<CallDetectionMonitor>) {
    let own_bundle_id = app.config().identifier.clone();
    let spawned = std::thread::Builder::new()
        .name("call-detection".into())
        .spawn(move || run(&app, &monitor, platform_detector(), &own_bundle_id));
    if let Err(error) = spawned {
        eprintln!("[notacion] call detection could not start: {error}");
    }
}

fn run(
    app: &AppHandle,
    monitor: &CallDetectionMonitor,
    mut detector: Box<dyn CallDetector>,
    own_bundle_id: &str,
) {
    let started = Instant::now();
    let mut has_logged_error = false;
    loop {
        std::thread::sleep(POLL_INTERVAL);
        if !monitor.is_enabled() {
            // `set_enabled(false)` already reset the rules and hid the prompt.
            continue;
        }
        let Some(state) = app.try_state::<AppState>() else {
            continue;
        };
        let is_recording = state.meeting_recorder().is_busy();
        let apps = match detector.input_activity() {
            Ok(activity) => call_apps(&activity, own_bundle_id),
            Err(error) => {
                if !has_logged_error {
                    eprintln!(
                        "[notacion] call detection cannot read the microphone state: {error}"
                    );
                    has_logged_error = true;
                }
                Vec::new()
            }
        };
        let now_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        match monitor.step(&apps, is_recording, now_ms) {
            Some(PromptAction::Show(call_app)) => {
                if let Err(error) = prompt_window::show_call_prompt(app, &call_app) {
                    eprintln!("[notacion] could not show the call prompt: {error}");
                }
            }
            Some(PromptAction::Hide) => prompt_window::hide_call_prompt_logged(app),
            None => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zoom() -> CallApp {
        CallApp {
            key: "us.zoom.xos".to_owned(),
            display_name: Some("Zoom".to_owned()),
        }
    }

    #[test]
    fn turning_detection_off_forgets_the_prompt() {
        let monitor = CallDetectionMonitor::new(true);
        monitor.step(&[zoom()], false, 0);
        assert_eq!(
            monitor.step(&[zoom()], false, 3_000),
            Some(PromptAction::Show(zoom()))
        );
        assert!(monitor.set_enabled(false));
        assert!(!monitor.is_enabled());
        assert_eq!(monitor.accept(), None);
        assert!(!monitor.set_enabled(true));
    }

    #[test]
    fn accept_and_dismiss_take_the_prompted_app_once() {
        let monitor = CallDetectionMonitor::new(true);
        assert_eq!(monitor.dismiss(), None);
        monitor.step(&[zoom()], false, 0);
        monitor.step(&[zoom()], false, 3_000);
        assert_eq!(monitor.accept(), Some(zoom()));
        assert_eq!(monitor.dismiss(), None);
    }
}
