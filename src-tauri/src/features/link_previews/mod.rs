//! Link previews: the title and favicon of a bare URL written in a note,
//! shown on its link chip. One network fetch per page (cached), under a
//! strict URL and address policy (`url_policy.rs`); favicons are served to
//! the webview through the `notacion-favicon://` scheme (`protocol.rs`).

pub mod adapters;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod html_meta;
pub mod ports;
pub mod protocol;
pub mod service;
pub mod url_policy;

/// Folder under the app's cache directory that holds link previews.
pub const LINK_PREVIEWS_DIR_NAME: &str = "link-previews";
