//! Floating meeting controls: a small frameless, always-on-top window that shows
//! the elapsed time and the pause, mute and stop controls of the active meeting.
//! It only calls the existing meeting commands; this feature owns the window,
//! its placement and the saved position.

pub mod commands;
pub mod placement;

use crate::app_state::AppState;
use crate::features::theme::ports::{PreferenceKey, PreferenceStore};
use crate::ipc::error::AppError;
use placement::{Area, Point, Size};
use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, Runtime, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

/// Window label; capabilities grant the popup commands to this label only.
pub const MEETING_POPUP_WINDOW_LABEL: &str = "meeting-popup";
/// The two layouts of the popup. `Compact` is a small pill (recording dot, timer,
/// one combined meter, stop and expand); `Expanded` is a card with one row per
/// recorded track (identifier, meter, mute) plus pause and stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PopupMode {
    Compact,
    Expanded,
}

/// Transparent margin around the drawn pill or card, in logical pixels, so its
/// soft shadow is not clipped.
const POPUP_SHADOW_MARGIN: f64 = 6.0;
/// Card widths (window width minus the two margins).
const COMPACT_CARD_WIDTH: f64 = 228.0;
const EXPANDED_CARD_WIDTH: f64 = 304.0;
const COMPACT_CARD_HEIGHT: f64 = 44.0;
/// Expanded card: padding + header + gap, then one row per track, then gap +
/// action row + padding (see `meeting-popup-panel.css`).
const EXPANDED_CARD_CHROME_HEIGHT: f64 = 12.0 + 32.0 + 12.0 + 12.0 + 36.0 + 12.0;
const TRACK_ROW_HEIGHT: f64 = 40.0;
const TRACK_ROW_GAP: f64 = 6.0;
/// Most tracks a meeting records: the microphone and system audio.
pub const MAX_POPUP_TRACKS: u8 = 2;

/// Logical window size of a popup layout. `track_count` is clamped to 1..=2:
/// an in-person meeting has one track row, a call two.
pub fn popup_window_size(mode: PopupMode, track_count: u8) -> (f64, f64) {
    let margins = POPUP_SHADOW_MARGIN * 2.0;
    match mode {
        PopupMode::Compact => (COMPACT_CARD_WIDTH + margins, COMPACT_CARD_HEIGHT + margins),
        PopupMode::Expanded => {
            let rows = f64::from(track_count.clamp(1, MAX_POPUP_TRACKS));
            let tracks = rows * TRACK_ROW_HEIGHT + (rows - 1.0) * TRACK_ROW_GAP;
            (
                EXPANDED_CARD_WIDTH + margins,
                EXPANDED_CARD_CHROME_HEIGHT + tracks + margins,
            )
        }
    }
}

const WINDOW_QUERY_KEY: &str = "window";
const MEETING_QUERY_KEY: &str = "meeting";
const POPUP_QUERY_VALUE: &str = "meeting-popup";

/// Query string for the popup route (`main.tsx`) and the meeting it controls.
/// `parse_with_params` percent-encodes the id, so it never breaks the URL. The
/// base URL is a constant, so the empty fallback is unreachable in practice.
fn popup_query(meeting_id: &str) -> String {
    Url::parse_with_params(
        "http://localhost/",
        [
            (WINDOW_QUERY_KEY, POPUP_QUERY_VALUE),
            (MEETING_QUERY_KEY, meeting_id),
        ],
    )
    .ok()
    .and_then(|url| url.query().map(str::to_owned))
    .unwrap_or_default()
}

/// Shows the popup for `meeting_id`, creating the window on first use and
/// pointing an existing window at the meeting when it differs.
pub fn show_meeting_popup<R: Runtime>(app: &AppHandle<R>, meeting_id: &str) -> tauri::Result<()> {
    let query = popup_query(meeting_id);
    let window = match app.get_webview_window(MEETING_POPUP_WINDOW_LABEL) {
        Some(window) => {
            retarget_if_needed(&window, &query)?;
            window
        }
        None => build_window(app, &query)?,
    };
    place_window(app, &window)?;
    window.show()?;
    window.set_focus()?;
    Ok(())
}

/// Hides the popup without stopping the recording. Never destroys the window.
pub fn hide_meeting_popup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    match app.get_webview_window(MEETING_POPUP_WINDOW_LABEL) {
        Some(window) => window.hide(),
        None => Ok(()),
    }
}

/// Persists the position on every move and turns the close request into a hide,
/// so the window keeps its label and saved position.
pub fn handle_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if window.label() != MEETING_POPUP_WINDOW_LABEL {
        return;
    }
    match event {
        WindowEvent::Moved(position) => {
            save_position(
                window.app_handle(),
                Point {
                    x: position.x,
                    y: position.y,
                },
            );
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Err(error) = window.hide() {
                eprintln!("[notacion] could not hide the meeting popup: {error}");
            }
        }
        _ => {}
    }
}

fn retarget_if_needed<R: Runtime>(window: &WebviewWindow<R>, query: &str) -> tauri::Result<()> {
    let mut url = window.url()?;
    if url.query() == Some(query) {
        return Ok(());
    }
    url.set_query(Some(query));
    window.navigate(url)
}

/// Resizes the popup for `mode`, keeping its top-left corner (the position the
/// user dragged it to) unless the new size would leave the screen.
pub fn resize_meeting_popup<R: Runtime>(
    app: &AppHandle<R>,
    mode: PopupMode,
    track_count: u8,
) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(MEETING_POPUP_WINDOW_LABEL) else {
        return Ok(());
    };
    let (width, height) = popup_window_size(mode, track_count);
    window.set_size(LogicalSize::new(width, height))?;
    let position = window.outer_position()?;
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let work_area = monitor.work_area();
    let point = placement::clamp_to_area(
        Point {
            x: position.x,
            y: position.y,
        },
        Size {
            width: physical_length(width, scale),
            height: physical_length(height, scale),
        },
        Area {
            x: work_area.position.x,
            y: work_area.position.y,
            width: work_area.size.width,
            height: work_area.size.height,
        },
    );
    if point.x != position.x || point.y != position.y {
        window.set_position(PhysicalPosition::new(point.x, point.y))?;
    }
    Ok(())
}

fn build_window<R: Runtime>(app: &AppHandle<R>, query: &str) -> tauri::Result<WebviewWindow<R>> {
    let (width, height) = popup_window_size(PopupMode::Expanded, MAX_POPUP_TRACKS);
    let window = WebviewWindowBuilder::new(
        app,
        MEETING_POPUP_WINDOW_LABEL,
        WebviewUrl::App(format!("index.html?{query}").into()),
    )
    .title("Meeting controls")
    .inner_size(width, height)
    .decorations(false)
    // Real transparency on macOS needs the private API; without it the window
    // keeps an opaque background behind the rounded card (see the report).
    .transparent(true)
    .always_on_top(true)
    // Follows the user to every Space / virtual desktop.
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .resizable(false)
    .visible(false)
    .build()?;
    join_full_screen_spaces(&window);
    Ok(window)
}

/// macOS: `visible_on_all_workspaces` only adds `CanJoinAllSpaces`; a window
/// (this popup, and the call-detection prompt, which reuses this helper) also
/// needs `FullScreenAuxiliary` to appear over an app in full screen (a
/// call in full-screen Zoom, Teams or Meet). AppKit is main-thread only, so the
/// flags are set there. Best effort: on failure the popup still shows on every
/// regular Space.
#[cfg(target_os = "macos")]
pub(crate) fn join_full_screen_spaces<R: Runtime>(window: &WebviewWindow<R>) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};

    let target = window.clone();
    let result = window.run_on_main_thread(move || {
        let Ok(pointer) = target.ns_window() else {
            return;
        };
        if pointer.is_null() {
            return;
        }
        // SAFETY: Tauri returns the live NSWindow of this window; it is only
        // used on the main thread, inside this closure, while `target` keeps
        // the window alive.
        let ns_window = unsafe { &*pointer.cast::<NSWindow>() };
        let behavior = ns_window.collectionBehavior()
            | NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary;
        ns_window.setCollectionBehavior(behavior);
    });
    if let Err(error) = result {
        eprintln!("[notacion] the meeting popup cannot join full-screen spaces: {error}");
    }
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn join_full_screen_spaces<R: Runtime>(_window: &WebviewWindow<R>) {}

/// Moves the window into the visible area of the monitor that holds the saved
/// position (or the primary monitor when there is none or it is off screen).
fn place_window<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) -> tauri::Result<()> {
    let saved = load_position(app);
    let monitor = match saved {
        Some(point) => app.monitor_from_point(f64::from(point.x), f64::from(point.y))?,
        None => None,
    };
    let monitor = match monitor {
        Some(monitor) => Some(monitor),
        None => app.primary_monitor()?,
    };
    let Some(monitor) = monitor else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let work_area = monitor.work_area();
    let area = Area {
        x: work_area.position.x,
        y: work_area.position.y,
        width: work_area.size.width,
        height: work_area.size.height,
    };
    // The window keeps the size of its current mode (set by the popup page).
    let current = window.outer_size()?;
    let size = Size {
        width: current.width.max(1),
        height: current.height.max(1),
    };
    let margin = physical_length(placement::DEFAULT_EDGE_MARGIN_LOGICAL, scale);
    let point = placement::place(saved, size, area, margin);
    window.set_position(PhysicalPosition::new(point.x, point.y))
}

pub(crate) fn physical_length(logical: f64, scale: f64) -> u32 {
    // Rounding a positive finite length to whole pixels; the clamp keeps it in u32 range.
    (logical * scale).round().clamp(1.0, f64::from(u32::MAX)) as u32
}

fn load_position<R: Runtime>(app: &AppHandle<R>) -> Option<Point> {
    let state = app.try_state::<AppState>()?;
    read_position(&state.preference_store())
}

fn save_position<R: Runtime>(app: &AppHandle<R>, point: Point) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if let Err(error) = write_position(&state.preference_store(), point) {
        eprintln!(
            "[notacion] could not save the meeting popup position: {}",
            error.message
        );
    }
}

/// Reads the saved position; a missing or malformed value means "no position".
fn read_position(store: &dyn PreferenceStore) -> Option<Point> {
    let raw = store.load(PreferenceKey::MeetingPopupPosition).ok()??;
    placement::decode(&raw)
}

fn write_position(store: &dyn PreferenceStore, point: Point) -> Result<(), AppError> {
    store.save(
        PreferenceKey::MeetingPopupPosition,
        &placement::encode(point),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn popup_query_carries_the_route_and_an_encoded_meeting_id() {
        assert_eq!(popup_query("a b&c"), "window=meeting-popup&meeting=a+b%26c");
    }

    #[test]
    fn saved_position_round_trips_through_the_settings_store() {
        use crate::features::theme::adapters::sqlite::SqlitePreferenceStore;
        use crate::persistence::Database;
        use std::sync::Arc;

        let store = SqlitePreferenceStore::new(Arc::new(
            Database::open_in_memory().expect("in-memory database"),
        ));
        assert_eq!(read_position(&store), None);

        let point = Point { x: -1920, y: 96 };
        write_position(&store, point).expect("save");
        assert_eq!(read_position(&store), Some(point));

        write_position(&store, Point { x: 10, y: 20 }).expect("overwrite");
        assert_eq!(read_position(&store), Some(Point { x: 10, y: 20 }));
    }

    #[test]
    fn popup_sizes_fit_each_mode_and_track_count() {
        assert_eq!(popup_window_size(PopupMode::Compact, 2), (240.0, 56.0));
        assert_eq!(popup_window_size(PopupMode::Compact, 1), (240.0, 56.0));
        // A call shows two track rows; a meeting in a room one.
        assert_eq!(popup_window_size(PopupMode::Expanded, 2), (316.0, 214.0));
        assert_eq!(popup_window_size(PopupMode::Expanded, 1), (316.0, 168.0));
        // Out-of-range counts are clamped to the tracks a meeting can have.
        assert_eq!(
            popup_window_size(PopupMode::Expanded, 0),
            popup_window_size(PopupMode::Expanded, 1)
        );
        assert_eq!(
            popup_window_size(PopupMode::Expanded, 9),
            popup_window_size(PopupMode::Expanded, 2)
        );
    }

    #[test]
    fn physical_length_scales_and_rounds() {
        assert_eq!(physical_length(260.0, 2.0), 520);
        assert_eq!(physical_length(56.0, 1.5), 84);
    }
}
