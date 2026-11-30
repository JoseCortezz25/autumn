//! External boundaries of link previews: the network and the on-disk cache.

use super::domain::{CachedPreview, ContentHash};
use tauri::Url;

/// What a fetch expects back; it decides whether the body is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BodyKind {
    /// A page: the body is read only when it is HTML.
    Html,
    /// A favicon: the body is always read (its signature decides).
    Image,
}

impl BodyKind {
    /// Whether a response with `content_type` should have its body read.
    pub fn wants_body(self, content_type: Option<&str>) -> bool {
        match self {
            Self::Image => true,
            Self::Html => content_type.is_none_or(|value| {
                let essence = value
                    .split(';')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase();
                essence == "text/html" || essence == "application/xhtml+xml"
            }),
        }
    }
}

/// One HTTP response, redirects not followed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FetchedResponse {
    pub status: u16,
    /// The `Location` header of a redirect.
    pub location: Option<String>,
    pub content_type: Option<String>,
    /// At most the requested number of bytes (empty when not read).
    pub body: Vec<u8>,
    /// The body was longer than the limit.
    pub is_truncated: bool,
}

impl FetchedResponse {
    pub fn is_redirect(&self) -> bool {
        matches!(self.status, 301 | 302 | 303 | 307 | 308)
    }

    pub fn is_success(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// Why a fetch gave no response.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FetchError {
    /// The host resolved to an address that is not public.
    BlockedAddress,
    /// Offline, DNS failure, timeout, TLS or protocol error.
    Network,
}

/// Makes one GET request (no cookies, no credentials, redirects not
/// followed) and reads at most `max_bytes` of the body.
pub trait PageFetcher: Send + Sync {
    fn fetch(
        &self,
        url: &Url,
        kind: BodyKind,
        max_bytes: usize,
    ) -> Result<FetchedResponse, FetchError>;
}

/// The on-disk cache of previews (keyed by the hash of the normalized URL)
/// and favicon bytes (keyed by the hash of their content).
pub trait PreviewCache: Send + Sync {
    fn load(&self, key: &ContentHash) -> Option<CachedPreview>;
    fn store(&self, key: &ContentHash, url: &str, preview: &CachedPreview);
    /// Stores favicon bytes (already checked) and returns their id.
    fn store_favicon(&self, bytes: &[u8]) -> Option<ContentHash>;
    /// Favicon bytes by id, only when they still pass the checks.
    fn load_favicon(&self, id: &ContentHash) -> Option<Vec<u8>>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_bodies_are_read_only_for_html() {
        assert!(BodyKind::Html.wants_body(None));
        assert!(BodyKind::Html.wants_body(Some("text/html; charset=utf-8")));
        assert!(BodyKind::Html.wants_body(Some("Application/XHTML+XML")));
        assert!(!BodyKind::Html.wants_body(Some("application/pdf")));
        assert!(!BodyKind::Html.wants_body(Some("image/png")));
        assert!(BodyKind::Image.wants_body(Some("text/html")));
    }

    #[test]
    fn classifies_statuses() {
        let response = |status| FetchedResponse {
            status,
            ..FetchedResponse::default()
        };
        assert!(response(301).is_redirect() && response(308).is_redirect());
        assert!(!response(304).is_redirect());
        assert!(response(200).is_success() && !response(404).is_success());
    }
}
