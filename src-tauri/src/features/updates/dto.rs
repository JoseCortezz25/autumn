//! IPC contracts for application updates (camelCase JSON).

use serde::Serialize;

/// Emitted to the main window while downloading an update package.
pub const UPDATE_PROGRESS_EVENT: &str = "update-download-progress";

/// Emitted to the main window when the macOS application menu triggers a check.
#[cfg(target_os = "macos")]
pub const MENU_CHECK_FOR_UPDATES_EVENT: &str = "menu-check-for-updates";

/// Current application version and whether the updater signing key is configured.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterInfoDto {
    pub current_version: String,
    pub is_configured: bool,
}

/// Result of checking GitHub Releases for a newer version of Autumn.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum UpdateCheckResultDto {
    #[serde(rename_all = "camelCase")]
    NotConfigured { current_version: String },
    #[serde(rename_all = "camelCase")]
    UpToDate { current_version: String },
    #[serde(rename_all = "camelCase")]
    Available {
        current_version: String,
        version: String,
        published_at: Option<String>,
        notes: Option<String>,
    },
}

/// Download progress payload emitted while fetching a signed update package.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgressDto {
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
}

impl UpdateDownloadProgressDto {
    pub fn from_bytes(downloaded_bytes: u64, total_bytes: Option<u64>) -> Self {
        let percent = total_bytes.and_then(|total| {
            downloaded_bytes
                .saturating_mul(100)
                .checked_div(total)
                .map(|scaled| scaled.min(100) as u8)
        });
        Self {
            downloaded_bytes,
            total_bytes,
            percent,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updater_info_serializes_camel_case() {
        let dto = UpdaterInfoDto {
            current_version: "0.4.1".into(),
            is_configured: true,
        };
        let value = serde_json::to_value(&dto).expect("serialize");
        assert_eq!(value["currentVersion"], "0.4.1");
        assert_eq!(value["isConfigured"], true);
        assert!(value.get("current_version").is_none());
    }

    #[test]
    fn check_result_variants_serialize_with_snake_case_tag_and_camel_case_fields() {
        let available = UpdateCheckResultDto::Available {
            current_version: "0.4.1".into(),
            version: "0.5.0".into(),
            published_at: Some("2026-12-25T12:00:00Z".into()),
            notes: Some("Bug fixes".into()),
        };
        let value = serde_json::to_value(&available).expect("serialize");
        assert_eq!(value["status"], "available");
        assert_eq!(value["currentVersion"], "0.4.1");
        assert_eq!(value["version"], "0.5.0");
        assert_eq!(value["publishedAt"], "2026-12-25T12:00:00Z");
        assert_eq!(value["notes"], "Bug fixes");
        assert!(value.get("current_version").is_none());

        let up_to_date = UpdateCheckResultDto::UpToDate {
            current_version: "0.4.1".into(),
        };
        let value = serde_json::to_value(&up_to_date).expect("serialize");
        assert_eq!(value["status"], "up_to_date");
        assert_eq!(value["currentVersion"], "0.4.1");

        let not_configured = UpdateCheckResultDto::NotConfigured {
            current_version: "0.4.1".into(),
        };
        let value = serde_json::to_value(&not_configured).expect("serialize");
        assert_eq!(value["status"], "not_configured");
        assert_eq!(value["currentVersion"], "0.4.1");
    }

    #[test]
    fn download_progress_computes_clamped_percent() {
        let half = UpdateDownloadProgressDto::from_bytes(50, Some(100));
        assert_eq!(half.percent, Some(50));

        let overflow = UpdateDownloadProgressDto::from_bytes(150, Some(100));
        assert_eq!(overflow.percent, Some(100));

        let unknown = UpdateDownloadProgressDto::from_bytes(50, None);
        assert_eq!(unknown.percent, None);

        let zero = UpdateDownloadProgressDto::from_bytes(0, Some(0));
        assert_eq!(zero.percent, None);

        let value = serde_json::to_value(&half).expect("serialize");
        assert_eq!(value["downloadedBytes"], 50);
        assert_eq!(value["totalBytes"], 100);
        assert_eq!(value["percent"], 50);
        assert!(value.get("downloaded_bytes").is_none());
    }
}
