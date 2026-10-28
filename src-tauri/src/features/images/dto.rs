//! IPC contracts for images. `add_image` receives raw bytes as the request
//! body; metadata travels in headers (see `commands.rs`).

use super::domain::ImageMeta;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDto {
    pub id: String,
    pub mime: String,
    pub size: i64,
    pub created_at: i64,
}

impl From<ImageMeta> for ImageDto {
    fn from(meta: ImageMeta) -> Self {
        Self {
            id: meta.id.as_str().to_owned(),
            mime: meta.mime,
            size: meta.size,
            created_at: meta.created_at,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::images::domain::ImageId;

    #[test]
    fn image_dto_uses_camel_case() {
        let value = serde_json::to_value(ImageDto::from(ImageMeta {
            id: ImageId::generate(),
            mime: "image/png".into(),
            size: 3,
            created_at: 7,
        }))
        .expect("serialize");
        assert_eq!(value["createdAt"], 7);
        assert_eq!(value["size"], 3);
    }
}
