//! Image domain: identity, allowed formats, and size limits.

use crate::features::text_rules;
use crate::ipc::error::AppError;

pub const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ImageId(String);

impl ImageId {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        text_rules::parse_uuid(raw)
            .map(Self)
            .ok_or_else(|| AppError::validation("The image id is not valid."))
    }

    pub fn generate() -> Self {
        Self(uuid::Uuid::new_v4().to_string())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Allow-listed raster formats. SVG is intentionally excluded (it can carry scripts).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageMime {
    Png,
    Jpeg,
    Gif,
    Webp,
}

impl ImageMime {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "image/png" => Ok(Self::Png),
            "image/jpeg" | "image/jpg" => Ok(Self::Jpeg),
            "image/gif" => Ok(Self::Gif),
            "image/webp" => Ok(Self::Webp),
            _ => Err(AppError::validation(
                "Only PNG, JPEG, GIF, and WebP images are supported.",
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Gif => "image/gif",
            Self::Webp => "image/webp",
        }
    }

    /// True when `bytes` start with this format's file signature.
    pub fn matches_signature(self, bytes: &[u8]) -> bool {
        match self {
            Self::Png => bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
            Self::Jpeg => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
            Self::Gif => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
            Self::Webp => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        }
    }
}

/// Validated image payload ready to persist.
pub struct ImageBytes {
    pub mime: ImageMime,
    pub bytes: Vec<u8>,
}

impl ImageBytes {
    pub fn parse(mime: &str, bytes: Vec<u8>) -> Result<Self, AppError> {
        let mime = ImageMime::parse(mime)?;
        if bytes.is_empty() {
            return Err(AppError::validation("The image is empty."));
        }
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(AppError::validation(format!(
                "Images cannot exceed {} MB.",
                MAX_IMAGE_BYTES / (1024 * 1024)
            )));
        }
        if !mime.matches_signature(&bytes) {
            return Err(AppError::validation(
                "The image content does not match its declared type.",
            ));
        }
        Ok(Self { mime, bytes })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageMeta {
    pub id: ImageId,
    pub mime: String,
    pub size: i64,
    pub created_at: i64,
}

#[derive(Debug)]
pub struct StoredImage {
    pub mime: String,
    pub bytes: Vec<u8>,
}

#[cfg(test)]
pub(crate) mod fixtures {
    /// Smallest valid PNG signature prefix followed by filler bytes.
    pub fn png_bytes() -> Vec<u8> {
        let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        bytes.extend_from_slice(&[0u8; 16]);
        bytes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_svg_and_unknown_types() {
        assert!(ImageMime::parse("image/svg+xml").is_err());
        assert!(ImageMime::parse("text/html").is_err());
        assert_eq!(
            ImageMime::parse("IMAGE/JPG").expect("jpeg"),
            ImageMime::Jpeg
        );
    }

    #[test]
    fn validates_signature_and_size() {
        assert!(ImageBytes::parse("image/png", fixtures::png_bytes()).is_ok());
        assert!(ImageBytes::parse("image/gif", fixtures::png_bytes()).is_err());
        assert!(ImageBytes::parse("image/png", Vec::new()).is_err());
        let mut oversized = fixtures::png_bytes();
        oversized.resize(MAX_IMAGE_BYTES + 1, 0);
        assert!(ImageBytes::parse("image/png", oversized).is_err());
        let mut webp = b"RIFF\0\0\0\0WEBP".to_vec();
        webp.extend_from_slice(&[0u8; 8]);
        assert!(ImageBytes::parse("image/webp", webp).is_ok());
    }
}
