//! Persistence port for user preferences (backed by the `settings` table).

use crate::ipc::error::AppError;

/// Closed set of preference keys; the adapter never accepts a raw key from input.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreferenceKey {
    Theme,
    EditorMode,
}

impl PreferenceKey {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Theme => "theme",
            Self::EditorMode => "editor_mode",
        }
    }
}

pub trait PreferenceStore {
    fn load(&self, key: PreferenceKey) -> Result<Option<String>, AppError>;
    fn save(&self, key: PreferenceKey, value: &str) -> Result<(), AppError>;
}
