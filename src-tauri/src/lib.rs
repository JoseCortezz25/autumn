#[cfg(target_os = "macos")]
mod app_menu;
mod app_state;
#[cfg(test)]
mod contract_tests;
mod features;
mod ipc;
mod persistence;

use app_state::{AppState, MAIN_WINDOW_LABEL};
use features::images::protocol::{IMAGE_URI_SCHEME, build_image_response};
use features::link_previews::protocol::{FAVICON_URI_SCHEME, build_favicon_response};
use features::{
    databases, export, groups, images, link_previews, mcp, meetings, notes, theme, transcription,
};
use tauri::http::{Response, StatusCode};
use tauri::{Manager, RunEvent, WindowEvent};

fn status_response(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

/// Gives the main window a native backdrop so the translucent app shell has a
/// blurred wallpaper behind it instead of the raw desktop. Windows 11 uses
/// Mica; older builds fall back to acrylic. Without this the window would be
/// see-through but unblurred, which reads as a bug rather than as glass.
#[cfg(target_os = "windows")]
fn apply_window_backdrop(app: &tauri::AppHandle) {
    use features::theme::{domain::ThemeMode, service};
    use window_vibrancy::{apply_acrylic, apply_mica};

    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let stored = app
        .try_state::<AppState>()
        .and_then(|state| service::get_theme(&state.preference_store()).ok())
        .unwrap_or_default();
    let dark = match stored {
        ThemeMode::Dark => true,
        ThemeMode::Light => false,
        ThemeMode::System => window
            .theme()
            .map(|theme| theme == tauri::Theme::Dark)
            .unwrap_or(true),
    };
    if apply_mica(&window, Some(dark)).is_err() {
        let tint = if dark {
            (24, 23, 22, 140)
        } else {
            (250, 249, 246, 140)
        };
        let _ = apply_acrylic(&window, Some(tint));
    }
}

#[cfg(not(target_os = "windows"))]
fn apply_window_backdrop(_app: &tauri::AppHandle) {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Replaces the default macOS menu, whose Cmd+W "Close Window" would
    // swallow the close-tab shortcut (see `app_menu`).
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(app_menu::build)
        .on_menu_event(app_menu::handle_event);
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    features::quick_note::handle_shortcut(app, shortcut, event)
                })
                .build(),
        )
        .register_asynchronous_uri_scheme_protocol(IMAGE_URI_SCHEME, |ctx, request, responder| {
            if ctx.webview_label() != MAIN_WINDOW_LABEL {
                responder.respond(status_response(StatusCode::FORBIDDEN));
                return;
            }
            let Some(state) = ctx.app_handle().try_state::<AppState>() else {
                responder.respond(status_response(StatusCode::SERVICE_UNAVAILABLE));
                return;
            };
            let store = state.image_store();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(build_image_response(&store, &path));
            });
        })
        .register_asynchronous_uri_scheme_protocol(FAVICON_URI_SCHEME, |ctx, request, responder| {
            if ctx.webview_label() != MAIN_WINDOW_LABEL {
                responder.respond(status_response(StatusCode::FORBIDDEN));
                return;
            }
            let Some(state) = ctx.app_handle().try_state::<AppState>() else {
                responder.respond(status_response(StatusCode::SERVICE_UNAVAILABLE));
                return;
            };
            let cache = state.preview_cache();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(build_favicon_response(cache.as_ref(), &path));
            });
        })
        .setup(|app| {
            app_state::initialize(app)?;
            apply_window_backdrop(app.handle());
            features::meeting_popup::register(app.handle());
            features::quick_note::register_shortcut(app.handle());
            features::call_detection::start(app.handle());
            Ok(())
        })
        // Closing the main window finishes a running recording so its file is
        // valid; the floating controls then hide with it.
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW_LABEL && matches!(event, WindowEvent::Destroyed) {
                finalize_meeting_recording(window.app_handle());
                features::meeting_popup::sync_meeting_popup(window.app_handle());
            }
            features::meeting_popup::handle_window_event(window, event);
        })
        .invoke_handler(tauri::generate_handler![
            notes::commands::list_notes,
            notes::commands::search_notes,
            notes::commands::get_note,
            notes::commands::create_note,
            notes::commands::update_note,
            notes::commands::delete_note,
            notes::commands::move_note_to_group,
            notes::commands::move_note_to_parent,
            notes::commands::reorder_note,
            notes::commands::pin_note,
            notes::commands::unpin_note,
            notes::commands::list_note_titles,
            notes::commands::resolve_note_link,
            notes::commands::get_backlinks,
            notes::commands::get_note_graph,
            notes::commands::get_note_stats,
            groups::commands::list_groups,
            groups::commands::create_group,
            groups::commands::rename_group,
            groups::commands::delete_group,
            groups::commands::reorder_groups,
            images::commands::add_image,
            images::commands::read_image,
            link_previews::commands::get_link_preview,
            theme::commands::get_theme,
            theme::commands::set_theme,
            theme::commands::get_vim_mode,
            theme::commands::set_vim_mode,
            theme::commands::get_editor_mode,
            theme::commands::set_editor_mode,
            theme::commands::get_transparency,
            theme::commands::set_transparency,
            export::commands::export_note,
            export::commands::export_group,
            export::commands::export_all_notes,
            export::commands::begin_pdf_export,
            export::commands::write_pdf_export_file,
            export::commands::finish_pdf_export,
            mcp::commands::get_mcp_setup,
            databases::commands::create_database,
            databases::commands::create_database_from_table,
            databases::commands::list_databases,
            databases::commands::get_database,
            databases::commands::list_database_rows,
            databases::commands::create_database_row,
            databases::commands::update_row_properties,
            databases::commands::move_row_to_database,
            databases::commands::unlink_row,
            databases::commands::delete_database,
            databases::commands::add_database_column,
            databases::commands::rename_database_column,
            databases::commands::change_database_column_type,
            databases::commands::update_database_column_options,
            databases::commands::rename_database_select_option,
            databases::commands::delete_database_column,
            databases::commands::reorder_database_columns,
            databases::commands::rename_database,
            databases::commands::update_database_view,
            databases::commands::rename_database_row,
            databases::commands::reorder_database_row,
            databases::commands::duplicate_database_rows,
            databases::commands::delete_database_rows,
            meetings::commands::create_meeting,
            meetings::commands::list_meetings_for_note,
            meetings::commands::get_meeting,
            meetings::commands::get_meeting_detail,
            meetings::commands::rename_meeting,
            meetings::commands::update_meeting_notes,
            meetings::commands::delete_meeting,
            meetings::commands::start_meeting_recording,
            meetings::commands::pause_meeting_recording,
            meetings::commands::resume_meeting_recording,
            meetings::commands::toggle_meeting_mute,
            meetings::commands::stop_meeting_recording,
            meetings::commands::get_meeting_recording_level,
            transcription::commands::start_transcription,
            transcription::commands::get_transcription_status,
            transcription::commands::cancel_transcription,
            features::quick_note::commands::hide_quick_note,
            features::quick_note::commands::notify_notes_changed,
            features::meeting_popup::commands::hide_meeting_popup,
            features::meeting_popup::commands::resize_meeting_popup,
            features::call_detection::commands::get_call_detection,
            features::call_detection::commands::set_call_detection,
            features::call_detection::commands::accept_call_prompt,
            features::call_detection::commands::dismiss_call_prompt,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                finalize_meeting_recording(app);
            }
        });
}

/// Finishes the running meeting recording, if any. Errors are logged, never shown:
/// the app is closing.
fn finalize_meeting_recording(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let repository = state.meeting_repository();
    if let Err(error) =
        meetings::service::finalize_active_recording(&repository, &state.meeting_recorder())
    {
        eprintln!("[autumn] could not finish the meeting recording: {error}");
    }
}
