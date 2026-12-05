//! Meetings: a meeting is a block hosted by an ordinary note (contract §14),
//! with its own notes and a transcript made of timed segments.

pub mod adapters;
pub mod commands;
pub mod domain;
pub mod dto;
pub mod markers;
pub mod ports;
pub mod recording;
pub mod service;
pub mod signal_watch;
pub mod timeline;

/// Event sent to the main window and the floating popup after a recording
/// command ran, whichever window ran it. Both re-read the stored meeting.
pub const MEETING_CHANGED_EVENT: &str = "meeting-changed";
