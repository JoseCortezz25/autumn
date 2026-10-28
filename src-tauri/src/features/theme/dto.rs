//! IPC contracts for the theme preference.

use super::domain::ThemeMode;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetThemeRequest {
    pub theme: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeDto {
    pub theme: String,
}

impl From<ThemeMode> for ThemeDto {
    fn from(mode: ThemeMode) -> Self {
        Self {
            theme: mode.as_str().to_owned(),
        }
    }
}
