//! Tauri input adapter for link previews.

use super::dto::{GetLinkPreviewRequest, LinkPreviewDto};
use crate::app_state::AppState;
use crate::ipc::error::AppErrorDto;
use crate::ipc::{ensure_main_window, run_blocking};
use tauri::{State, Webview};

/// The title and favicon of a link written in a note. The page is fetched
/// once over the network (then cached) under the URL and address policy of
/// `url_policy.rs`; an unreachable page gives an empty preview.
#[tauri::command]
pub async fn get_link_preview(
    state: State<'_, AppState>,
    webview: Webview,
    request: GetLinkPreviewRequest,
) -> Result<LinkPreviewDto, AppErrorDto> {
    ensure_main_window(webview.label())?;
    let previews = state.link_previews();
    run_blocking(move || previews.get_preview(&request.url).map(LinkPreviewDto::from)).await
}
