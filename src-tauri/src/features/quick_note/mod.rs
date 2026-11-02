//! Quick-note overlay: a small frameless, always-on-top window opened by a
//! global shortcut from any application. Creating the note goes through the
//! regular `create_note` command; this feature only owns the window and the
//! shortcut registration (done in Rust, so the webview never gets plugin
//! permissions).

pub mod commands;

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

/// Single source of the overlay shortcut. Change it here only.
pub const QUICK_NOTE_SHORTCUT: &str = "CommandOrControl+Shift+Space";
/// Window label; capabilities grant the overlay commands to this label only.
pub const QUICK_NOTE_WINDOW_LABEL: &str = "quick-note";
/// Same app bundle; `main.tsx` picks the overlay from this query.
const QUICK_NOTE_WINDOW_URL: &str = "index.html?window=quick-note";
const QUICK_NOTE_WIDTH: f64 = 640.0;
const QUICK_NOTE_HEIGHT: f64 = 96.0;

/// Registers `QUICK_NOTE_SHORTCUT`. A failure (for example a shortcut another
/// app already owns) is logged and never aborts startup.
pub fn register_shortcut<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = app.global_shortcut().register(QUICK_NOTE_SHORTCUT) {
        eprintln!("[notacion] could not register the quick note shortcut: {error}");
    }
}

/// Plugin handler: shows the overlay on key press (not on release).
pub fn handle_shortcut<R: Runtime>(app: &AppHandle<R>, _shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed {
        return;
    }
    if let Err(error) = show_quick_note(app) {
        eprintln!("[notacion] could not show the quick note window: {error}");
    }
}

/// Creates the overlay on first use, then shows and focuses it. The window is
/// hidden, never destroyed, when the user dismisses it.
pub fn show_quick_note<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let window = match app.get_webview_window(QUICK_NOTE_WINDOW_LABEL) {
        Some(window) => window,
        None => build_window(app)?,
    };
    window.show()?;
    window.set_focus()?;
    Ok(())
}

fn build_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    WebviewWindowBuilder::new(
        app,
        QUICK_NOTE_WINDOW_LABEL,
        WebviewUrl::App(QUICK_NOTE_WINDOW_URL.into()),
    )
    .title("Quick note")
    .inner_size(QUICK_NOTE_WIDTH, QUICK_NOTE_HEIGHT)
    .decorations(false)
    // Needs macOS private API for real transparency; otherwise the window
    // keeps an opaque background (see the report).
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .visible(false)
    .center()
    .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    #[test]
    fn default_shortcut_is_a_valid_accelerator() {
        assert!(Shortcut::from_str(QUICK_NOTE_SHORTCUT).is_ok());
    }
}
