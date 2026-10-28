//! `notacion-image://` URI scheme: serves image BLOBs from SQLite to the webview.

use super::ports::ImageStore;
use super::service;
use crate::ipc::error::ErrorCode;
use tauri::http::{Response, StatusCode, header};

pub const IMAGE_URI_SCHEME: &str = "notacion-image";

/// Extracts the image id from the request path. macOS/Linux deliver
/// `notacion-image://localhost/<id>`, Windows `http://notacion-image.localhost/<id>`.
pub fn image_id_from_path(path: &str) -> &str {
    path.trim_matches('/')
}

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

/// Builds the HTTP response for an image request. Only ids of images stored in
/// SQLite resolve; nothing ever maps to a filesystem path.
pub fn build_image_response(store: &dyn ImageStore, path: &str) -> Response<Vec<u8>> {
    match service::get_image(store, image_id_from_path(path)) {
        Ok(image) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, image.mime)
            .header(
                header::CACHE_CONTROL,
                "private, max-age=31536000, immutable",
            )
            .header("X-Content-Type-Options", "nosniff")
            .body(image.bytes)
            .unwrap_or_else(|_| empty_response(StatusCode::INTERNAL_SERVER_ERROR)),
        Err(error) => empty_response(match error.code {
            ErrorCode::ValidationFailed => StatusCode::BAD_REQUEST,
            ErrorCode::NotFound => StatusCode::NOT_FOUND,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::images::adapters::sqlite::SqliteImageStore;
    use crate::features::images::domain::fixtures::png_bytes;
    use crate::persistence::Database;
    use std::sync::Arc;

    #[test]
    fn serves_stored_image_and_rejects_bad_paths() {
        let store = SqliteImageStore::new(Arc::new(Database::open_in_memory().expect("db")));
        let meta = service::add_image(&store, None, "image/png", png_bytes()).expect("add");

        let ok = build_image_response(&store, &format!("/{}", meta.id.as_str()));
        assert_eq!(ok.status(), StatusCode::OK);
        assert_eq!(ok.headers()[header::CONTENT_TYPE], "image/png");
        assert_eq!(ok.body(), &png_bytes());

        let traversal = build_image_response(&store, "/../../etc/passwd");
        assert_eq!(traversal.status(), StatusCode::BAD_REQUEST);

        let missing = build_image_response(&store, &format!("/{}", uuid::Uuid::new_v4()));
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    }
}
