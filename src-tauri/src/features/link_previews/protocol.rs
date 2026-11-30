//! `notacion-favicon://` URI scheme: serves cached favicons to the webview
//! (which may not load remote images). The path is a content id, validated
//! as 64 lowercase hex characters, so a request never names a file path.

use super::domain::{ContentHash, FaviconFormat};
use super::ports::PreviewCache;
use tauri::http::{Response, StatusCode, header};

pub const FAVICON_URI_SCHEME: &str = "notacion-favicon";

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

/// Builds the response for a favicon request. macOS/Linux deliver
/// `notacion-favicon://localhost/<id>`, Windows
/// `http://notacion-favicon.localhost/<id>`.
pub fn build_favicon_response(cache: &dyn PreviewCache, path: &str) -> Response<Vec<u8>> {
    let Some(id) = ContentHash::parse(path.trim_matches('/')) else {
        return empty_response(StatusCode::BAD_REQUEST);
    };
    let Some(bytes) = cache.load_favicon(&id) else {
        return empty_response(StatusCode::NOT_FOUND);
    };
    let Some(format) = FaviconFormat::sniff(&bytes) else {
        return empty_response(StatusCode::NOT_FOUND);
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, format.mime())
        .header(
            header::CACHE_CONTROL,
            "private, max-age=31536000, immutable",
        )
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'")
        .body(bytes)
        .unwrap_or_else(|_| empty_response(StatusCode::INTERNAL_SERVER_ERROR))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::link_previews::adapters::disk_cache::DiskPreviewCache;

    #[test]
    fn serves_cached_favicons_and_rejects_bad_paths() {
        let dir = std::env::temp_dir().join(format!("notacion-favicons-{}", uuid::Uuid::new_v4()));
        let cache = DiskPreviewCache::new(dir.clone());
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        png.extend_from_slice(&[1_u8; 8]);
        let id = cache.store_favicon(&png).expect("stored");

        let ok = build_favicon_response(&cache, &format!("/{}", id.as_str()));
        assert_eq!(ok.status(), StatusCode::OK);
        assert_eq!(ok.headers()[header::CONTENT_TYPE], "image/png");
        assert_eq!(ok.headers()["X-Content-Type-Options"], "nosniff");
        assert_eq!(ok.body(), &png);

        let nested = format!("/{}/x", id.as_str());
        for bad in ["/../../etc/passwd", "/", "/ABC", nested.as_str()] {
            assert_eq!(
                build_favicon_response(&cache, bad).status(),
                StatusCode::BAD_REQUEST,
                "{bad}"
            );
        }
        let missing = ContentHash::of(b"missing");
        assert_eq!(
            build_favicon_response(&cache, &format!("/{}", missing.as_str())).status(),
            StatusCode::NOT_FOUND
        );
        let _ = std::fs::remove_dir_all(dir);
    }
}
