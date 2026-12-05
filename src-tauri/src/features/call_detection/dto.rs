//! IPC contracts for call detection (camelCase JSON).

use crate::features::meetings::domain::Meeting;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallDetectionSettingDto {
    pub is_enabled: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetCallDetectionRequest {
    pub is_enabled: bool,
}

/// "Record" on the prompt. The title is composed by the prompt page (copy and
/// date format live in the UI) and validated as a note title in Rust.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcceptCallPromptRequest {
    pub title: String,
}

/// Sent to the main window (`CALL_MEETING_CREATED_EVENT`) and returned to the
/// prompt after "Record": the meeting to open and whether it is recording.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallMeetingDto {
    pub meeting_id: String,
    /// The new note that holds the meeting's block: the one to open.
    pub note_id: String,
    pub is_recording: bool,
    /// Why the recording did not start, when it did not (safe message only).
    pub error_message: Option<String>,
}

impl CallMeetingDto {
    pub fn new(meeting: &Meeting, error_message: Option<String>) -> Self {
        Self {
            meeting_id: meeting.id.as_str().to_owned(),
            note_id: meeting.note_id.as_str().to_owned(),
            is_recording: error_message.is_none(),
            error_message,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn setting_wire_format_is_camel_case_and_strict() {
        assert_eq!(
            serde_json::to_value(CallDetectionSettingDto { is_enabled: true }).expect("json"),
            json!({ "isEnabled": true })
        );
        let request: SetCallDetectionRequest =
            serde_json::from_value(json!({ "isEnabled": false })).expect("parse");
        assert!(!request.is_enabled);
        assert!(
            serde_json::from_value::<SetCallDetectionRequest>(json!({ "isEnabled": "no" }))
                .is_err()
        );
        assert!(
            serde_json::from_value::<SetCallDetectionRequest>(
                json!({ "isEnabled": true, "extra": 1 })
            )
            .is_err()
        );
    }

    #[test]
    fn accept_request_and_call_meeting_wire_format() {
        let request: AcceptCallPromptRequest =
            serde_json::from_value(json!({ "title": "Zoom call" })).expect("parse");
        assert_eq!(request.title, "Zoom call");
        assert!(
            serde_json::from_value::<AcceptCallPromptRequest>(json!({ "appName": "Zoom" }))
                .is_err()
        );
        let dto = CallMeetingDto {
            meeting_id: "m".to_owned(),
            note_id: "n".to_owned(),
            is_recording: false,
            error_message: Some("No microphone.".to_owned()),
        };
        assert_eq!(
            serde_json::to_value(dto).expect("json"),
            json!({
                "meetingId": "m",
                "noteId": "n",
                "isRecording": false,
                "errorMessage": "No microphone."
            })
        );
    }
}
