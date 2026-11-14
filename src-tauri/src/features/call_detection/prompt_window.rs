//! The "Call detected — record this call?" window: small, frameless, always on
//! top, on every Space and over full-screen apps (same helper as the meeting
//! popup), in the top-right corner of the primary screen. It is shown without
//! taking focus, so typing in the call app is never interrupted.

use super::domain::CallApp;
use crate::features::meeting_popup::placement::{self, Area, Size};
use crate::features::meeting_popup::{join_full_screen_spaces, physical_length};
use tauri::{
    AppHandle, Manager, PhysicalPosition, Runtime, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

/// Window label; capabilities grant the prompt commands to this label only.
pub const CALL_PROMPT_WINDOW_LABEL: &str = "call-prompt";

/// Transparent margin around the card (its shadow), in logical pixels.
const PROMPT_SHADOW_MARGIN: f64 = 6.0;
/// Card size; must match `call-prompt-card.css`.
const PROMPT_CARD_WIDTH: f64 = 340.0;
const PROMPT_CARD_HEIGHT: f64 = 112.0;

const WINDOW_QUERY_KEY: &str = "window";
const APP_QUERY_KEY: &str = "app";
const PROMPT_QUERY_VALUE: &str = "call-prompt";

/// Logical size of the prompt window (card plus shadow margins).
pub fn prompt_window_size() -> (f64, f64) {
    let margins = PROMPT_SHADOW_MARGIN * 2.0;
    (PROMPT_CARD_WIDTH + margins, PROMPT_CARD_HEIGHT + margins)
}

/// Route query for `main.tsx`, plus the app name when it is known. The name is
/// percent-encoded, and the page renders it as text only.
fn prompt_query(call_app: &CallApp) -> String {
    let mut pairs = vec![(WINDOW_QUERY_KEY, PROMPT_QUERY_VALUE)];
    if let Some(name) = call_app.display_name.as_deref() {
        pairs.push((APP_QUERY_KEY, name));
    }
    Url::parse_with_params("http://localhost/", pairs)
        .ok()
        .and_then(|url| url.query().map(str::to_owned))
        .unwrap_or_default()
}

/// Shows the prompt for `call_app`, creating the window on first use and
/// pointing it at the new app otherwise. Never focuses it.
pub fn show_call_prompt<R: Runtime>(app: &AppHandle<R>, call_app: &CallApp) -> tauri::Result<()> {
    let query = prompt_query(call_app);
    let window = match app.get_webview_window(CALL_PROMPT_WINDOW_LABEL) {
        Some(window) => {
            retarget_if_needed(&window, &query)?;
            window
        }
        None => build_window(app, &query)?,
    };
    place_top_right(app, &window)?;
    window.show()
}

pub fn hide_call_prompt<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    match app.get_webview_window(CALL_PROMPT_WINDOW_LABEL) {
        Some(window) => window.hide(),
        None => Ok(()),
    }
}

/// Hides the prompt; a failure is logged (the next poll or click tries again).
pub fn hide_call_prompt_logged<R: Runtime>(app: &AppHandle<R>) {
    if let Err(error) = hide_call_prompt(app) {
        eprintln!("[notacion] could not hide the call prompt: {error}");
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

fn build_window<R: Runtime>(app: &AppHandle<R>, query: &str) -> tauri::Result<WebviewWindow<R>> {
    let (width, height) = prompt_window_size();
    let window = WebviewWindowBuilder::new(
        app,
        CALL_PROMPT_WINDOW_LABEL,
        WebviewUrl::App(format!("index.html?{query}").into()),
    )
    .title("Call detected")
    .inner_size(width, height)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .visible_on_all_workspaces(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(false)
    .visible(false)
    .build()?;
    join_full_screen_spaces(&window);
    Ok(window)
}

fn place_top_right<R: Runtime>(app: &AppHandle<R>, window: &WebviewWindow<R>) -> tauri::Result<()> {
    let Some(monitor) = app.primary_monitor()? else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let work_area = monitor.work_area();
    let (width, height) = prompt_window_size();
    let point = placement::default_position(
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
        physical_length(placement::DEFAULT_EDGE_MARGIN_LOGICAL, scale),
    );
    window.set_position(PhysicalPosition::new(point.x, point.y))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_carries_the_route_and_an_encoded_app_name() {
        let named = CallApp {
            key: "com.microsoft.teams2".to_owned(),
            display_name: Some("Microsoft Teams & Co".to_owned()),
        };
        assert_eq!(
            prompt_query(&named),
            "window=call-prompt&app=Microsoft+Teams+%26+Co"
        );
        let unknown = CallApp {
            key: "unknown".to_owned(),
            display_name: None,
        };
        assert_eq!(prompt_query(&unknown), "window=call-prompt");
    }

    #[test]
    fn window_is_the_card_plus_its_shadow_margins() {
        assert_eq!(prompt_window_size(), (352.0, 124.0));
    }
}
