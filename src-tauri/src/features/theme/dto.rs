//! IPC contracts for the theme and editor-mode preferences.

use super::domain::{EditorMode, ThemeMode};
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetEditorModeRequest {
    pub editor_mode: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorModeDto {
    pub editor_mode: String,
}

impl From<EditorMode> for EditorModeDto {
    fn from(mode: EditorMode) -> Self {
        Self {
            editor_mode: mode.as_str().to_owned(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetVimModeRequest {
    pub enabled: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VimModeDto {
    pub enabled: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editor_mode_wire_format_is_camel_case() {
        let json = serde_json::to_value(EditorModeDto::from(EditorMode::LiveOnly)).expect("json");
        assert_eq!(json, serde_json::json!({ "editorMode": "live_only" }));

        let request: SetEditorModeRequest =
            serde_json::from_value(serde_json::json!({ "editorMode": "toggle" })).expect("parse");
        assert_eq!(request.editor_mode, "toggle");

        assert!(
            serde_json::from_value::<SetEditorModeRequest>(
                serde_json::json!({ "editorMode": "toggle", "extra": true })
            )
            .is_err()
        );
    }
}
