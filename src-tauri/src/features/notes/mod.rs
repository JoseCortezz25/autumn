pub mod adapters;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod links;
pub mod page_markers;
pub mod ports;
pub mod service;

/// Event emitted to the main window when another process committed changes.
pub const NOTES_CHANGED_EVENT: &str = "notes-changed";
