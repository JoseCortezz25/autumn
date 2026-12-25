pub mod call_detection;
pub mod databases;
pub mod export;
pub mod groups;
pub mod images;
pub mod link_previews;
pub mod mcp;
pub mod meeting_popup;
pub mod meetings;
pub mod notes;
pub mod quick_note;
pub mod theme;
pub mod transcription;
pub mod updates;

/// Shared text validation used by several feature domains.
pub(crate) mod text_rules {
    /// True when `value` contains control characters (newlines, tabs, NUL, ...).
    pub fn has_control_chars(value: &str) -> bool {
        value.chars().any(char::is_control)
    }

    /// Parses an app-issued identifier (UUID). Returns the canonical lowercase form.
    pub fn parse_uuid(raw: &str) -> Option<String> {
        uuid::Uuid::parse_str(raw.trim())
            .ok()
            .map(|id| id.hyphenated().to_string())
    }
}
