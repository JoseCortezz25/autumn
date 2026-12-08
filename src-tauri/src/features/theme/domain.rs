//! Appearance and editing preference domain.

use crate::ipc::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ThemeMode {
    Light,
    Dark,
    #[default]
    System,
}

impl ThemeMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
            Self::System => "system",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "light" => Ok(Self::Light),
            "dark" => Ok(Self::Dark),
            "system" => Ok(Self::System),
            _ => Err(AppError::validation("The theme mode is not valid.")),
        }
    }
}

/// How much of the native window backdrop the surfaces let through.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TransparencyIntensity {
    #[default]
    Subtle,
    Balanced,
    Strong,
}

impl TransparencyIntensity {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Subtle => "subtle",
            Self::Balanced => "balanced",
            Self::Strong => "strong",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "subtle" => Ok(Self::Subtle),
            "balanced" => Ok(Self::Balanced),
            "strong" => Ok(Self::Strong),
            _ => Err(AppError::validation(
                "The transparency intensity is not valid.",
            )),
        }
    }
}

/// Editing preference. Both values edit notes: `toggle` offers the Raw/Live
/// switch, `live_only` hides it and always edits with the live preview.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum EditorMode {
    #[default]
    Toggle,
    LiveOnly,
}

/// Value written by earlier builds for the always-preview preference.
const LEGACY_VIEW_ONLY: &str = "view_only";

impl EditorMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Toggle => "toggle",
            Self::LiveOnly => "live_only",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "toggle" => Ok(Self::Toggle),
            "live_only" => Ok(Self::LiveOnly),
            _ => Err(AppError::validation("The editor mode is not valid.")),
        }
    }

    /// Reads a persisted value: accepts the current values plus the legacy
    /// `view_only`, which maps to `live_only`. Unknown values yield `None`.
    pub fn from_stored(raw: &str) -> Option<Self> {
        if raw == LEGACY_VIEW_ONLY {
            return Some(Self::LiveOnly);
        }
        Self::parse(raw).ok()
    }
}
