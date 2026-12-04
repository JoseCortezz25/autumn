//! Floating meeting controls: a small frameless, always-on-top window that shows
//! the elapsed time and the pause, mute and stop controls of the active meeting.
//! It only calls the existing meeting commands; this feature owns the window,
//! when it is on screen (`visibility`), its placement and the saved position.

pub mod commands;
pub mod dto;
pub mod placement;
pub mod visibility;

use crate::app_state::{AppState, MAIN_WINDOW_LABEL};
use crate::features::theme::ports::{PreferenceKey, PreferenceStore};
use crate::ipc::error::AppError;
use dto::PopupVisibilityDto;
use placement::{Area, Point, Size};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Runtime, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use visibility::PopupState;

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

/// Event sent to the popup page when the window is shown or hidden. The page
/// reads the recording level and the clock only while it is on screen.
pub const MEETING_POPUP_VISIBILITY_EVENT: &str = "meeting-popup-visibility-changed";

/// Focus changes settle this long before the popup follows them. Focus moves
/// in steps (activating the app, then the clicked window), so a decision on
/// the first step could flash the popup or hide it under the pointer.
const FOCUS_SETTLE: Duration = Duration::from_millis(150);
/// A new popup page that has not sized its window by then is shown anyway.
const LAYOUT_READY_FALLBACK: Duration = Duration::from_millis(1500);

/// Visibility state of the popup, managed by Tauri. Its lock is short and is
/// never held across a window call.
pub struct PopupVisibility {
    state: Mutex<PopupState>,
}

impl PopupVisibility {
    fn new(is_main_focused: bool) -> Self {
        Self {
            state: Mutex::new(PopupState::new(is_main_focused)),
        }
    }

    /// The state is plain data, so a panicked holder cannot leave it inconsistent.
    fn lock(&self) -> MutexGuard<'_, PopupState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Runs `update` on the popup state, if it is registered.
fn with_state<R: Runtime, T>(
    app: &AppHandle<R>,
    update: impl FnOnce(&mut PopupState) -> T,
) -> Option<T> {
    let visibility = app.try_state::<PopupVisibility>()?;
    let mut state = visibility.lock();
    Some(update(&mut state))
}

/// Registers the visibility state. Call once at startup, after the main
/// window exists; its current focus seeds the state.
pub fn register<R: Runtime>(app: &AppHandle<R>) {
    let is_main_focused = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .and_then(|window| window.is_focused().ok())
        .unwrap_or(false);
    app.manage(PopupVisibility::new(is_main_focused));
}

/// Re-applies the visibility rule. Call after anything that can change it: a
/// recording starting, pausing or ending, a focus change, the page sizing the
/// window. Creates (hidden) or retargets the window for a live recording, so
/// its page is loaded and sized before it is ever shown, then shows or hides
/// it on the main thread.
pub fn sync_meeting_popup<R: Runtime>(app: &AppHandle<R>) {
    sync(app, false);
}

/// `sync_meeting_popup`, optionally re-sending the current visibility to the
/// page even when it does not change (see `PopupState::plan`).
fn sync<R: Runtime>(app: &AppHandle<R>, force_announce: bool) {
    if let Some(meeting_id) = live_meeting_id(app)
        && let Err(error) = prepare_window(app, &meeting_id)
    {
        eprintln!("[notacion] could not prepare the meeting popup: {error}");
    }
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || apply_visibility(&handle, force_announce)) {
        eprintln!("[notacion] could not update the meeting popup: {error}");
    }
}

/// Hides the popup until the user comes back to the main window or the
/// recording ends (Escape, the hide command, or a close request). The
/// recording continues.
pub fn dismiss_meeting_popup<R: Runtime>(app: &AppHandle<R>) {
    with_state(app, PopupState::dismiss);
    sync_meeting_popup(app);
}

/// The popup page sized the window for its layout: it may be shown now. The
/// page calls this once it listens for visibility changes, so the current
/// visibility is re-sent: a page that loaded after the window was shown (the
/// fallback timer) would otherwise never learn it is on screen.
pub fn mark_layout_ready<R: Runtime>(app: &AppHandle<R>) {
    with_state(app, PopupState::mark_layout_ready);
    sync(app, true);
}

fn live_meeting_id<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let state = app.try_state::<AppState>()?;
    let meeting_id = state.meeting_recorder().active_meeting_id()?;
    Some(meeting_id.as_str().to_owned())
}

/// Builds the window for `meeting_id` on first use (hidden) or points the
/// existing one at it. A new page restarts the layout-ready wait.
fn prepare_window<R: Runtime>(app: &AppHandle<R>, meeting_id: &str) -> tauri::Result<()> {
    let query = popup_query(meeting_id);
    let is_new_page = match app.get_webview_window(MEETING_POPUP_WINDOW_LABEL) {
        Some(window) => retarget_if_needed(&window, &query)?,
        None => {
            build_window(app, &query)?;
            true
        }
    };
    if is_new_page && let Some(epoch) = with_state(app, PopupState::layout_reloaded) {
        schedule_layout_fallback(app, epoch);
    }
    Ok(())
}

fn schedule_layout_fallback<R: Runtime>(app: &AppHandle<R>, epoch: u64) {
    let handle = app.clone();
    run_later(LAYOUT_READY_FALLBACK, move || {
        let has_elapsed = with_state(&handle, |state| state.layout_fallback_elapsed(epoch));
        if has_elapsed == Some(true) {
            sync_meeting_popup(&handle);
        }
    });
}

/// Runs `task` after `delay` on a short-lived thread. Used for rare events
/// (focus changes, page loads), never per frame.
fn run_later(delay: Duration, task: impl FnOnce() + Send + 'static) {
    let spawned = std::thread::Builder::new()
        .name("meeting-popup-timer".to_owned())
        .spawn(move || {
            std::thread::sleep(delay);
            task();
        });
    if let Err(error) = spawned {
        eprintln!("[notacion] could not schedule a meeting popup update: {error}");
    }
}

/// Main thread only: shows or hides the window to match the rule, and tells
/// the page. Every call reads the latest signals, so calls that arrive late
/// or twice still converge on the current state.
fn apply_visibility<R: Runtime>(app: &AppHandle<R>, force_announce: bool) {
    let Some(window) = app.get_webview_window(MEETING_POPUP_WINDOW_LABEL) else {
        return;
    };
    let is_recording_live = live_meeting_id(app).is_some();
    let Some(plan) = with_state(app, |state| state.plan(is_recording_live, force_announce)) else {
        return;
    };
    if let Some(should_show) = plan.change {
        let result = if should_show {
            place_window(app, &window).and_then(|()| show_without_focus(&window))
        } else {
            hide_window(&window)
        };
        match result {
            Ok(()) => {
                with_state(app, |state| state.applied(should_show, Instant::now()));
            }
            Err(error) => {
                eprintln!("[notacion] could not show or hide the meeting popup: {error}");
            }
        }
    }
    if !plan.should_announce {
        return;
    }
    let Some(is_visible) = with_state(app, |state| state.is_shown()) else {
        return;
    };
    if let Err(error) = app.emit_to(
        MEETING_POPUP_WINDOW_LABEL,
        MEETING_POPUP_VISIBILITY_EVENT,
        PopupVisibilityDto { is_visible },
    ) {
        eprintln!("[notacion] failed to emit {MEETING_POPUP_VISIBILITY_EVENT}: {error}");
    }
}

/// Puts the window on screen without making it key or activating the app, so
/// the user keeps typing where they are. A click still focuses it (its
/// keyboard shortcuts need that). `show()` would make it the key window.
#[cfg(target_os = "macos")]
fn show_without_focus<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    use objc2_app_kit::NSWindow;

    let pointer = window.ns_window()?;
    if pointer.is_null() {
        return window.show();
    }
    // SAFETY: Tauri returns the live NSWindow of this window, and this runs on
    // the main thread (`apply_visibility`) while `window` keeps it alive.
    let ns_window = unsafe { &*pointer.cast::<NSWindow>() };
    ns_window.orderFrontRegardless();
    Ok(())
}

/// Windows: tao shows with `SW_SHOW`, which activates the window (it honors
/// `focused(false)` only for the first show). `SW_SHOWNOACTIVATE` puts it on
/// screen without taking focus; a click still activates it.
#[cfg(windows)]
fn show_without_focus<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    use windows::Win32::UI::WindowsAndMessaging::{SW_SHOWNOACTIVATE, ShowWindow};

    let hwnd = window.hwnd()?;
    // SAFETY: `hwnd` is the live handle of this window, kept alive by
    // `window`, and this runs on the main thread (`apply_visibility`). The
    // return value is the previous visibility, not an error.
    let _ = unsafe { ShowWindow(hwnd, SW_SHOWNOACTIVATE) };
    Ok(())
}

/// Elsewhere the window is created unfocused (`focused(false)`) and shown.
#[cfg(not(any(target_os = "macos", windows)))]
fn show_without_focus<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    window.show()
}

/// Windows: the raw show above bypasses tao's own visibility flag, so tao's
/// `hide()` would see no change and do nothing. Hide the same raw way.
#[cfg(windows)]
fn hide_window<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    use windows::Win32::UI::WindowsAndMessaging::{SW_HIDE, ShowWindow};

    let hwnd = window.hwnd()?;
    // SAFETY: as in `show_without_focus`.
    let _ = unsafe { ShowWindow(hwnd, SW_HIDE) };
    Ok(())
}

#[cfg(not(windows))]
fn hide_window<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    window.hide()
}

/// Feeds focus changes into the visibility rule, persists the popup position
/// when the user moves the visible window and turns the popup's close request
/// into a dismissal, so the window keeps its label and saved position.
pub fn handle_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    let label = window.label();
    let app = window.app_handle();
    match event {
        WindowEvent::Focused(is_focused) if label == MAIN_WINDOW_LABEL => {
            let now = Instant::now();
            with_state(app, |state| state.main_focus_changed(*is_focused, now));
            sync_after_focus_settles(app);
        }
        WindowEvent::Focused(is_focused) if label == MEETING_POPUP_WINDOW_LABEL => {
            with_state(app, |state| state.popup_focus_changed(*is_focused));
            sync_after_focus_settles(app);
        }
        WindowEvent::Moved(position) if label == MEETING_POPUP_WINDOW_LABEL => {
            let point = Point {
                x: position.x,
                y: position.y,
            };
            if with_state(app, |state| state.should_save_move(point)) == Some(true) {
                save_position(app, point);
            }
        }
        WindowEvent::CloseRequested { api, .. } if label == MEETING_POPUP_WINDOW_LABEL => {
            api.prevent_close();
            let handle = app.clone();
            // Off the event handler: dismissing hides the window.
            run_later(Duration::ZERO, move || dismiss_meeting_popup(&handle));
        }
        _ => {}
    }
}

fn sync_after_focus_settles<R: Runtime>(app: &AppHandle<R>) {
    let handle = app.clone();
    run_later(FOCUS_SETTLE, move || sync_meeting_popup(&handle));
}

/// Points the window at `query`; true when that loads a new page.
fn retarget_if_needed<R: Runtime>(window: &WebviewWindow<R>, query: &str) -> tauri::Result<bool> {
    let mut url = window.url()?;
    if url.query() == Some(query) {
        return Ok(false);
    }
    url.set_query(Some(query));
    window.navigate(url)?;
    Ok(true)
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
        with_state(app, |state| state.expect_move(point));
        window.set_position(PhysicalPosition::new(point.x, point.y))?;
    }
    Ok(())
}

/// Builds the window hidden, at the page's default layout. The page sizes it
/// for the saved layout before the first show (see `mark_layout_ready`), so a
/// different saved layout never shows at this size.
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
    // Never steals focus when it appears (see `show_without_focus`).
    .focused(false)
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
    with_state(app, |state| state.expect_move(point));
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
