//! Persistence port for user preferences (backed by the `settings` table).

use crate::ipc::error::AppError;

/// Closed set of preference keys; the adapter never accepts a raw key from input.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreferenceKey {
    Theme,
    EditorMode,
    VimMode,
    /// Last `x,y` position of the meeting popup window (physical pixels).
    MeetingPopupPosition,
    /// Whether the app watches for calls and offers to record them (`on`/`off`).
    CallDetection,
    /// Whether surfaces let the window backdrop through (`on`/`off`).
    Transparency,
    /// `subtle`, `balanced` or `strong`.
    TransparencyIntensity,
}

impl PreferenceKey {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Theme => "theme",
            Self::EditorMode => "editor_mode",
            Self::VimMode => "vim_mode",
            Self::MeetingPopupPosition => "meeting_popup_position",
            Self::CallDetection => "call_detection",
            Self::Transparency => "transparency",
            Self::TransparencyIntensity => "transparency_intensity",
        }
    }
}

pub trait PreferenceStore {
    fn load(&self, key: PreferenceKey) -> Result<Option<String>, AppError>;
    fn save(&self, key: PreferenceKey, value: &str) -> Result<(), AppError>;
    fn save_many(&self, entries: &[(PreferenceKey, &str)]) -> Result<(), AppError>;
}
