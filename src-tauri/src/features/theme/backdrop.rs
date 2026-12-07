//! Native window backdrop and appearance sync for the main window.
//!
//! Keeps macOS `NSVisualEffectView` vibrancy and Windows Mica/acrylic aligned
//! with the stored theme and transparency preferences at startup and whenever
//! either setting or the OS appearance changes.

#[cfg(any(target_os = "macos", target_os = "windows"))]
use super::{domain::ThemeMode, service};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use tauri::Manager;

/// Synchronizes the main window's native theme and backdrop effect with the
/// persisted preferences.
#[cfg(any(target_os = "macos", target_os = "windows"))]
pub fn sync(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };

    let (theme_mode, transparency_enabled) = app
        .try_state::<AppState>()
        .map(|state| {
            let store = state.preference_store();
            let mode = service::get_theme(&store).unwrap_or_default();
            let enabled = service::get_transparency(&store)
                .map(|(enabled, _)| enabled)
                .unwrap_or(true);
            (mode, enabled)
        })
        .unwrap_or((ThemeMode::System, true));

    let tauri_theme = match theme_mode {
        ThemeMode::Dark => Some(tauri::Theme::Dark),
        ThemeMode::Light => Some(tauri::Theme::Light),
        ThemeMode::System => None,
    };
    let _ = window.set_theme(tauri_theme);

    apply_platform_backdrop(&window, theme_mode, transparency_enabled);
}

#[cfg(target_os = "macos")]
fn apply_platform_backdrop(
    window: &tauri::WebviewWindow,
    _theme_mode: ThemeMode,
    transparency_enabled: bool,
) {
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        // Clear any existing blur view first so repeated syncs never stack
        // multiple NSVisualEffectView subviews.
        let _ = window_vibrancy::clear_vibrancy(&target);
        if transparency_enabled {
            let _ = window_vibrancy::apply_vibrancy(
                &target,
                window_vibrancy::NSVisualEffectMaterial::UnderWindowBackground,
                None,
                None,
            );
        }
    });
}

#[cfg(target_os = "windows")]
fn apply_platform_backdrop(
    window: &tauri::WebviewWindow,
    theme_mode: ThemeMode,
    transparency_enabled: bool,
) {
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        if transparency_enabled {
            let dark = match theme_mode {
                ThemeMode::Dark => true,
                ThemeMode::Light => false,
                ThemeMode::System => target
                    .theme()
                    .map(|theme| theme == tauri::Theme::Dark)
                    .unwrap_or(true),
            };
            if window_vibrancy::apply_mica(&target, Some(dark)).is_err() {
                let tint = if dark {
                    (24, 23, 22, 140)
                } else {
                    (250, 249, 246, 140)
                };
                let _ = window_vibrancy::apply_acrylic(&target, Some(tint));
            }
        } else {
            let _ = window_vibrancy::clear_mica(&target);
            let _ = window_vibrancy::clear_acrylic(&target);
        }
    });
}

/// Linux has no uniform compositor blur API; the CSS shell stays opaque under
/// `html[data-linux-main-window='true']` while intra-window glass still works.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn sync(app: &tauri::AppHandle) {
    let _ = app;
}
