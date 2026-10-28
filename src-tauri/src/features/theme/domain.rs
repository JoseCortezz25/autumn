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

/// How notes open: `toggle` offers the Edit/View switch, `view_only` hides it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum EditorMode {
    #[default]
    Toggle,
    ViewOnly,
}

impl EditorMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Toggle => "toggle",
            Self::ViewOnly => "view_only",
        }
    }

    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw {
            "toggle" => Ok(Self::Toggle),
            "view_only" => Ok(Self::ViewOnly),
            _ => Err(AppError::validation("The editor mode is not valid.")),
        }
    }
}
