//! Note domain: identity, value objects, limits, and entities.

use crate::features::databases::domain::DatabaseId;
use crate::features::groups::domain::GroupId;
use crate::features::text_rules;
use crate::ipc::error::AppError;
use serde_json::{Map, Value};

pub const MAX_NOTE_TITLE_CHARS: usize = 200;
pub const MAX_NOTE_CONTENT_BYTES: usize = 1_048_576;
pub const MAX_NOTE_ICON_CHARS: usize = 64;
pub const MAX_SEARCH_QUERY_CHARS: usize = 200;
pub const MAX_SEARCH_RESULTS: usize = 500;
pub const DEFAULT_NOTE_TITLE: &str = "Untitled";

/// Closed palette for `notes.icon_color` (contract §3.3).
pub const NOTE_ICON_COLOR_NAMES: &[&str] = &[
    "default", "gray", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "red",
];

/// Vibrant palette sampled when a note is created without an explicit color.
pub const RANDOM_NOTE_ICON_COLOR_NAMES: &[&str] = &[
    "orange", "yellow", "green", "teal", "blue", "purple", "pink", "red",
];

/// Curated Phosphor Duotone slugs sampled when a note is created without an explicit icon.
pub const DEFAULT_RANDOM_NOTE_ICONS: &[&str] = &[
    "rocket-launch",
    "lightbulb",
    "book-open",
    "sparkle",
    "compass",
    "leaf",
    "flame",
    "code",
    "brain",
    "star",
    "planet",
    "palette",
    "coffee",
    "feather",
    "diamond",
    "target",
    "notebook",
    "pencil-line",
    "bookmark-simple",
    "puzzle-piece",
    "sun",
    "moon-stars",
    "mountains",
    "tree",
    "flower-lotus",
    "music-notes",
    "camera",
    "globe",
    "graduation-cap",
    "flask",
    "chart-line-up",
    "terminal-window",
    "git-branch",
    "cpu",
    "folder-notch",
    "briefcase",
    "calendar-blank",
    "clock",
    "heart",
    "crown",
    "magic-wand",
    "lightning",
    "campfire",
    "butterfly",
    "anchor",
    "trophy",
    "shield-check",
    "key",
];

/// Validated lowercase ASCII icon slug (contract §3.3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteIcon(String);

impl NoteIcon {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.len() > MAX_NOTE_ICON_CHARS {
            return Err(AppError::validation(format!(
                "The note icon must be 1 to {MAX_NOTE_ICON_CHARS} characters."
            )));
        }
        let bytes = trimmed.as_bytes();
        let valid_edge = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
        if !valid_edge(bytes[0]) || !valid_edge(bytes[bytes.len() - 1]) {
            return Err(AppError::validation("The note icon name is not valid."));
        }
        let mut previous_hyphen = false;
        for &byte in bytes {
            if byte == b'-' {
                if previous_hyphen {
                    return Err(AppError::validation("The note icon name is not valid."));
                }
                previous_hyphen = true;
            } else if byte.is_ascii_lowercase() || byte.is_ascii_digit() {
                previous_hyphen = false;
            } else {
                return Err(AppError::validation("The note icon name is not valid."));
            }
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn from_static(slug: &'static str) -> Self {
        Self(slug.to_owned())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Closed tint palette for a note's icon (contract §3.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoteIconColor {
    Default,
    Gray,
    Orange,
    Yellow,
    Green,
    Teal,
    Blue,
    Purple,
    Pink,
    Red,
}

impl NoteIconColor {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "default" => Ok(Self::Default),
            "gray" => Ok(Self::Gray),
            "orange" => Ok(Self::Orange),
            "yellow" => Ok(Self::Yellow),
            "green" => Ok(Self::Green),
            "teal" => Ok(Self::Teal),
            "blue" => Ok(Self::Blue),
            "purple" => Ok(Self::Purple),
            "pink" => Ok(Self::Pink),
            "red" => Ok(Self::Red),
            _ => Err(AppError::validation(format!(
                "The note icon color is not valid. Use one of: {}.",
                NOTE_ICON_COLOR_NAMES.join(", ")
            ))),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Default => "default",
            Self::Gray => "gray",
            Self::Orange => "orange",
            Self::Yellow => "yellow",
            Self::Green => "green",
            Self::Teal => "teal",
            Self::Blue => "blue",
            Self::Purple => "purple",
            Self::Pink => "pink",
            Self::Red => "red",
        }
    }
}

/// Picks a random icon and vibrant tint color for a freshly created note.
pub fn random_note_icon() -> (NoteIcon, NoteIconColor) {
    let bytes = *uuid::Uuid::new_v4().as_bytes();
    let icon_seed = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
    let color_seed = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    let icon_slug = DEFAULT_RANDOM_NOTE_ICONS[icon_seed % DEFAULT_RANDOM_NOTE_ICONS.len()];
    let color_name = RANDOM_NOTE_ICON_COLOR_NAMES[color_seed % RANDOM_NOTE_ICON_COLOR_NAMES.len()];
    let color = NoteIconColor::parse(color_name).unwrap_or(NoteIconColor::Blue);
    (NoteIcon::from_static(icon_slug), color)
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct NoteId(String);

impl NoteId {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The note id is not valid."))
    }

    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    pub fn from_stored(raw: String) -> Self {
        Self(raw)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteTitle(String);

impl NoteTitle {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        let length = trimmed.chars().count();
        if length == 0 {
            return Err(AppError::validation("The note title cannot be empty."));
        }
        if length > MAX_NOTE_TITLE_CHARS {
            return Err(AppError::validation(format!(
                "The note title cannot exceed {MAX_NOTE_TITLE_CHARS} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(
                "The note title cannot contain control characters.",
            ));
        }
        Ok(Self(trimmed.to_owned()))
    }

    /// Title used on create when none (or a blank one) is supplied.
    pub fn parse_or_default(raw: Option<&str>) -> Result<Self, AppError> {
        match raw {
            Some(value) if !value.trim().is_empty() => Self::parse(value),
            _ => Ok(Self(DEFAULT_NOTE_TITLE.to_owned())),
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Note body as Markdown. Untrusted when rendered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownContent(String);

impl MarkdownContent {
    pub fn parse(raw: String) -> Result<Self, AppError> {
        if raw.len() > MAX_NOTE_CONTENT_BYTES {
            return Err(AppError::validation(format!(
                "The note content cannot exceed {MAX_NOTE_CONTENT_BYTES} bytes."
            )));
        }
        if raw.contains('\0') {
            return Err(AppError::validation(
                "The note content cannot contain NUL characters.",
            ));
        }
        Ok(Self(raw))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Normalized search text: trimmed, bounded; empty means "no filter".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchQuery(String);

impl SearchQuery {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        if trimmed.chars().count() > MAX_SEARCH_QUERY_CHARS {
            return Err(AppError::validation(format!(
                "The search text cannot exceed {MAX_SEARCH_QUERY_CHARS} characters."
            )));
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// `LIKE` pattern with `%`, `_` and `\` escaped (use with `ESCAPE '\'`).
    pub fn like_pattern(&self) -> String {
        let mut pattern = String::with_capacity(self.0.len() + 2);
        pattern.push('%');
        for character in self.0.chars() {
            if matches!(character, '%' | '_' | '\\') {
                pattern.push('\\');
            }
            pattern.push(character);
        }
        pattern.push('%');
        pattern
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Note {
    pub id: NoteId,
    pub title: String,
    pub content: String,
    pub group_id: Option<GroupId>,
    /// Optimistic-concurrency revision; bumped on every title/content update.
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
    /// Host note of the hierarchy; `None` for top-level notes.
    pub parent_id: Option<NoteId>,
    /// Database this note is a row of; `None` for ordinary pages.
    pub database_id: Option<DatabaseId>,
    /// Row values keyed by column id; keys of missing columns are kept.
    pub properties: Map<String, Value>,
    /// When the note was pinned (Unix ms); `None` when it is not pinned.
    pub pinned_at: Option<i64>,
    /// Phosphor icon slug; `None` renders the default note icon.
    pub icon: Option<String>,
    /// Closed palette tint name; `None` renders the default color.
    pub icon_color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteSummary {
    pub id: NoteId,
    pub title: String,
    pub group_id: Option<GroupId>,
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub parent_id: Option<NoteId>,
    pub database_id: Option<DatabaseId>,
    /// Manual order among the top-level notes of its group (lower first).
    pub position: i64,
    /// When the note was pinned (Unix ms); `None` when it is not pinned.
    pub pinned_at: Option<i64>,
    /// Phosphor icon slug; `None` renders the default note icon.
    pub icon: Option<String>,
    /// Closed palette tint name; `None` renders the default color.
    pub icon_color: Option<String>,
}

/// Side of the anchor note a reordered note lands on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotePlacement {
    Before,
    After,
}

/// Lightweight title entry for link autocomplete and client-side resolution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteTitleEntry {
    pub id: NoteId,
    pub title: String,
    pub created_at: i64,
    pub icon: Option<String>,
    pub icon_color: Option<String>,
}

/// A note that links to another note (contract §9.5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Backlink {
    pub source: NoteSummary,
    /// Excerpt of the source around its first link to the target.
    pub snippet: String,
    /// Number of links from the source to the target.
    pub link_count: usize,
}

/// One distinct (source, key) reference; `target_id` is `None` when unresolved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteGraphLink {
    pub source_id: NoteId,
    pub target_id: Option<NoteId>,
    pub target_key: String,
    /// Target text as first written in the source (labels ghost nodes).
    pub target_title: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteGraph {
    pub notes: Vec<NoteSummary>,
    pub links: Vec<NoteGraphLink>,
}

/// Westmost and eastmost real-world UTC offsets (UTC-12:00 .. UTC+14:00).
pub const MIN_TZ_OFFSET_MINUTES: i32 = -720;
pub const MAX_TZ_OFFSET_MINUTES: i32 = 840;

/// Minutes east of UTC used to bucket `created_at` into the viewer's local days.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TimezoneOffset(i32);

impl TimezoneOffset {
    pub fn parse(minutes: i32) -> Result<Self, AppError> {
        if (MIN_TZ_OFFSET_MINUTES..=MAX_TZ_OFFSET_MINUTES).contains(&minutes) {
            Ok(Self(minutes))
        } else {
            Err(AppError::validation(format!(
                "The timezone offset must be between {MIN_TZ_OFFSET_MINUTES} and \
                 {MAX_TZ_OFFSET_MINUTES} minutes."
            )))
        }
    }

    pub fn minutes(self) -> i32 {
        self.0
    }
}

/// Notes created on one local calendar day (`YYYY-MM-DD`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DailyNoteCount {
    pub day: String,
    pub count: i64,
}

/// Home-screen statistics. Deleted notes are gone from the table, so they are
/// never counted; `daily_counts` covers the whole history (days with at least
/// one note only, ascending) so streaks are not truncated by the heatmap window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteStats {
    pub total_notes: i64,
    pub total_groups: i64,
    /// Distinct (source note, target key) references in the link index.
    pub total_links: i64,
    pub daily_counts: Vec<DailyNoteCount>,
}

/// Title typed in a link, validated for resolution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkTarget(String);

impl LinkTarget {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        let trimmed = raw.trim();
        let length = trimmed.chars().count();
        if length == 0 || length > MAX_NOTE_TITLE_CHARS {
            return Err(AppError::validation(format!(
                "The link target must be 1 to {MAX_NOTE_TITLE_CHARS} characters."
            )));
        }
        if text_rules::has_control_chars(trimmed) {
            return Err(AppError::validation(
                "The link target cannot contain control characters.",
            ));
        }
        Ok(Self(trimmed.to_owned()))
    }

    /// Normalized resolution key (contract §9.2).
    pub fn key(&self) -> String {
        super::links::normalize_link_key(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timezone_offset_is_bounded_to_real_offsets() {
        assert_eq!(TimezoneOffset::parse(0).expect("utc").minutes(), 0);
        assert_eq!(TimezoneOffset::parse(-300).expect("est").minutes(), -300);
        assert_eq!(TimezoneOffset::parse(330).expect("ist").minutes(), 330);
        assert!(TimezoneOffset::parse(MIN_TZ_OFFSET_MINUTES).is_ok());
        assert!(TimezoneOffset::parse(MAX_TZ_OFFSET_MINUTES).is_ok());
        assert!(TimezoneOffset::parse(MIN_TZ_OFFSET_MINUTES - 1).is_err());
        assert!(TimezoneOffset::parse(MAX_TZ_OFFSET_MINUTES + 1).is_err());
        assert!(TimezoneOffset::parse(i32::MAX).is_err());
    }

    #[test]
    fn title_is_trimmed_bounded_and_defaulted() {
        assert_eq!(NoteTitle::parse("  Hi  ").expect("valid").as_str(), "Hi");
        assert!(NoteTitle::parse("").is_err());
        assert!(NoteTitle::parse(&"a".repeat(201)).is_err());
        assert!(NoteTitle::parse(&"a".repeat(200)).is_ok());
        assert!(NoteTitle::parse("line\nbreak").is_err());
        assert_eq!(
            NoteTitle::parse_or_default(None).expect("default").as_str(),
            DEFAULT_NOTE_TITLE
        );
        assert_eq!(
            NoteTitle::parse_or_default(Some("   "))
                .expect("default")
                .as_str(),
            DEFAULT_NOTE_TITLE
        );
    }

    #[test]
    fn content_is_bounded_in_bytes() {
        assert!(MarkdownContent::parse("a".repeat(MAX_NOTE_CONTENT_BYTES)).is_ok());
        assert!(MarkdownContent::parse("a".repeat(MAX_NOTE_CONTENT_BYTES + 1)).is_err());
        assert!(MarkdownContent::parse("a\0b".into()).is_err());
    }

    #[test]
    fn link_target_is_trimmed_bounded_and_keyed() {
        assert_eq!(LinkTarget::parse("  Café ").expect("valid").key(), "café");
        assert!(LinkTarget::parse("   ").is_err());
        assert!(LinkTarget::parse(&"a".repeat(201)).is_err());
        assert!(LinkTarget::parse("a\tb").is_err());
    }

    #[test]
    fn search_pattern_escapes_wildcards() {
        let query = SearchQuery::parse(" 50%_off\\ ").expect("valid");
        assert_eq!(query.like_pattern(), "%50\\%\\_off\\\\%");
        assert!(SearchQuery::parse("   ").expect("valid").is_empty());
        assert!(SearchQuery::parse(&"q".repeat(201)).is_err());
    }
}
