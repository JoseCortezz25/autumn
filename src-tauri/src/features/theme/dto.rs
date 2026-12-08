//! IPC contracts for the theme and editor-mode preferences.

use super::domain::{EditorMode, ThemeMode, TransparencyIntensity};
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetTransparencyRequest {
    pub enabled: bool,
    pub intensity: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransparencyDto {
    pub enabled: bool,
    pub intensity: String,
}

impl From<(bool, TransparencyIntensity)> for TransparencyDto {
    fn from((enabled, intensity): (bool, TransparencyIntensity)) -> Self {
        Self {
            enabled,
            intensity: intensity.as_str().to_owned(),
        }
    }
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

    #[test]
    fn transparency_wire_format_is_camel_case() {
        let json = serde_json::to_value(TransparencyDto::from((
            true,
            TransparencyIntensity::Balanced,
        )))
        .expect("json");
        assert_eq!(
            json,
            serde_json::json!({ "enabled": true, "intensity": "balanced" })
        );

        let request: SetTransparencyRequest =
            serde_json::from_value(serde_json::json!({ "enabled": false, "intensity": "strong" }))
                .expect("parse");
        assert!(!request.enabled);
        assert_eq!(request.intensity, "strong");

        assert!(
            serde_json::from_value::<SetTransparencyRequest>(serde_json::json!({
                "enabled": true,
                "intensity": "subtle",
                "extra": true
            }))
            .is_err()
        );
    }
}
