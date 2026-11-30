//! IPC contracts of `get_link_preview`.

use super::domain::LinkPreview;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GetLinkPreviewRequest {
    /// An `http`/`https` URL as written in the note.
    pub url: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LinkPreviewDto {
    /// The page title; `null` when unknown (the chip derives a name).
    pub title: Option<String>,
    /// Content id of the cached favicon, served as `notacion-favicon://<id>`.
    pub favicon_id: Option<String>,
    /// The URL after redirects.
    pub final_url: String,
}

impl From<LinkPreview> for LinkPreviewDto {
    fn from(preview: LinkPreview) -> Self {
        Self {
            title: preview.title,
            favicon_id: preview.favicon.map(|id| id.as_str().to_owned()),
            final_url: preview.final_url,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::link_previews::domain::ContentHash;
    use serde_json::json;

    #[test]
    fn request_is_strict_camel_case() {
        let request: GetLinkPreviewRequest =
            serde_json::from_value(json!({ "url": "https://a.example/" })).expect("parse");
        assert_eq!(request.url, "https://a.example/");
        assert!(
            serde_json::from_value::<GetLinkPreviewRequest>(
                json!({ "url": "https://a.example/", "path": "/etc" })
            )
            .is_err()
        );
        assert!(serde_json::from_value::<GetLinkPreviewRequest>(json!({})).is_err());
    }

    #[test]
    fn preview_serializes_camel_case() {
        let favicon = ContentHash::of(b"icon");
        let value = serde_json::to_value(LinkPreviewDto::from(LinkPreview {
            title: Some("Title".into()),
            favicon: Some(favicon.clone()),
            final_url: "https://a.example/".into(),
        }))
        .expect("serialize");
        assert_eq!(
            value,
            json!({
                "title": "Title",
                "faviconId": favicon.as_str(),
                "finalUrl": "https://a.example/"
            })
        );
        let empty = serde_json::to_value(LinkPreviewDto::from(LinkPreview {
            title: None,
            favicon: None,
            final_url: "https://a.example/".into(),
        }))
        .expect("serialize");
        assert_eq!(empty["title"], serde_json::Value::Null);
        assert_eq!(empty["faviconId"], serde_json::Value::Null);
    }
}
