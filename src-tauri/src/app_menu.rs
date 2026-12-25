//! macOS application menu.
//!
//! Tauri's default macOS menu binds Cmd+W to "Close Window". Native key
//! equivalents fire before the webview sees the key, so the app could never
//! use Cmd+W to close a tab. This menu mirrors the default one (app, Edit,
//! View and Window menus, so Undo/Copy/Paste and Quit keep working) but its
//! "Close Window" item has no accelerator (Cmd+W closes the active tab, and
//! does nothing when no tab is active). No item binds Cmd+R or Cmd+1…9
//! either, so the webview receives them.

use tauri::menu::{
    AboutMetadata, HELP_SUBMENU_ID, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::app_state::MAIN_WINDOW_LABEL;
use crate::features::updates::dto::MENU_CHECK_FOR_UPDATES_EVENT;

const CLOSE_WINDOW_ID: &str = "close-window";
const CHECK_FOR_UPDATES_ID: &str = "check-for-updates";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let package = app.package_info();
    let config = app.config();
    let about = AboutMetadata {
        name: Some(package.name.clone()),
        version: Some(package.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config
            .bundle
            .publisher
            .clone()
            .map(|publisher| vec![publisher]),
        ..Default::default()
    };

    let app_menu = Submenu::with_items(
        app,
        package.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &MenuItem::with_id(
                app,
                CHECK_FOR_UPDATES_ID,
                "Check for Updates…",
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;
    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            // No accelerator: Cmd+W closes the active tab in the webview.
            &MenuItem::with_id(app, CLOSE_WINDOW_ID, "Close Window", true, None::<&str>)?,
        ],
    )?;
    let help_menu = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?;

    Menu::with_items(
        app,
        &[&app_menu, &edit_menu, &view_menu, &window_menu, &help_menu],
    )
}

/// Handles custom macOS menu items:
/// - "Close Window" asks the window to close, so the webview still flushes
///   pending edits through its close-requested handler.
/// - "Check for Updates…" notifies the main window to trigger an update check.
pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() == CHECK_FOR_UPDATES_ID {
        if let Err(error) = app.emit_to(MAIN_WINDOW_LABEL, MENU_CHECK_FOR_UPDATES_EVENT, ()) {
            eprintln!("[autumn] could not emit update check menu event: {error}");
        }
        return;
    }
    if event.id() != CLOSE_WINDOW_ID {
        return;
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL)
        && let Err(error) = window.close()
    {
        eprintln!("[autumn] could not close the window: {error}");
    }
}
