//! IPC payloads of the meeting popup.

use serde::Serialize;

/// Payload of `meeting-popup-visibility-changed`, sent to the popup page.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PopupVisibilityDto {
    pub is_visible: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn visibility_payload_is_camel_case() {
        let payload =
            serde_json::to_value(PopupVisibilityDto { is_visible: true }).expect("serialize");
        assert_eq!(payload, json!({ "isVisible": true }));
    }
}
