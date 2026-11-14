//! Meetings: a meeting owns a manual-notes note and an (initially empty)
//! transcript made of timed segments.

pub mod adapters;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod ports;
pub mod recording;
pub mod service;
pub mod signal_watch;
pub mod timeline;

/// Event sent to the main window after a recording command ran, whichever window
/// ran it (the page or the floating popup). The page re-reads the stored meeting.
pub const MEETING_CHANGED_EVENT: &str = "meeting-changed";
