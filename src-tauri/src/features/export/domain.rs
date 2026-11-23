//! Export domain: file naming rules, image-link rewriting for `.md` copies,
//! and the limits on PDFs rendered by the webview.
//!
//! Everything here is pure; the filesystem adapter asks these functions for
//! names and the service decides what to write.

use crate::features::text_rules;
use crate::ipc::error::AppError;

/// Maximum characters kept from a title or group name in a file/folder name.
pub const MAX_FILE_STEM_CHARS: usize = 100;
/// Upper bound for collision suffixes (` (2)` … ` (N)`) before giving up.
pub const MAX_COLLISION_SUFFIX: u32 = 10_000;
/// Name used when a title sanitizes to nothing.
pub const FALLBACK_FILE_STEM: &str = "Untitled";
/// Folder created by an "export all notes" run inside the chosen folder.
pub const ALL_NOTES_FOLDER_NAME: &str = "Notacion export";
/// Sub-folder next to the `.md` files that holds exported images.
pub const ASSETS_FOLDER_NAME: &str = "assets";
pub const MARKDOWN_EXTENSION: &str = "md";
pub const PDF_EXTENSION: &str = "pdf";
/// Largest PDF the webview may send for one note (images are embedded).
pub const MAX_PDF_BYTES: usize = 100 * 1024 * 1024;
/// Most notes one PDF export may plan, so a session can only create a bounded
/// number of files (each planned note is written at most once).
pub const MAX_PDF_EXPORT_NOTES: usize = 5_000;
/// Every PDF file starts with this header.
const PDF_SIGNATURE: &[u8] = b"%PDF-";

const IMAGE_URI_PREFIX: &str = "notacion-image://";
const UUID_LENGTH: usize = 36;
const RESERVED_CHARS: &[char] = &['/', '\\', ':', '*', '?', '"', '<', '>', '|'];
const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Turns a note title or group name into a portable file stem: path
/// separators, reserved and control characters become spaces, whitespace is
/// collapsed, leading/trailing dots and spaces are trimmed, the length is
/// bounded, and Windows device names are suffixed with `_`.
pub fn sanitize_file_stem(raw: &str) -> String {
    let replaced: String = raw
        .chars()
        .map(|character| {
            if character.is_control() || RESERVED_CHARS.contains(&character) {
                ' '
            } else {
                character
            }
        })
        .collect();
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let bounded: String = collapsed.chars().take(MAX_FILE_STEM_CHARS).collect();
    let trimmed = bounded.trim_matches(|character: char| character == '.' || character == ' ');
    if trimmed.is_empty() {
        return FALLBACK_FILE_STEM.to_owned();
    }
    let device_part = trimmed.split('.').next().unwrap_or(trimmed);
    if WINDOWS_RESERVED_NAMES
        .iter()
        .any(|name| name.eq_ignore_ascii_case(device_part))
    {
        return format!("{trimmed}_");
    }
    trimmed.to_owned()
}

/// How a collision suffix is appended to a name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CollisionStyle {
    /// `Plan (2).md` — for notes and folders, readable in a file manager.
    Parenthesized,
    /// `<id>-2.png` — for assets, so Markdown links never contain spaces.
    Hyphenated,
}

fn file_name(stem: &str, extension: Option<&str>) -> String {
    match extension {
        Some(extension) => format!("{stem}.{extension}"),
        None => stem.to_owned(),
    }
}

/// Candidate name for the `attempt`-th try (1 is the plain name).
pub fn candidate_name(
    stem: &str,
    extension: Option<&str>,
    style: CollisionStyle,
    attempt: u32,
) -> String {
    if attempt <= 1 {
        return file_name(stem, extension);
    }
    let suffixed = match style {
        CollisionStyle::Parenthesized => format!("{stem} ({attempt})"),
        CollisionStyle::Hyphenated => format!("{stem}-{attempt}"),
    };
    file_name(&suffixed, extension)
}

/// First candidate name for which `is_taken` is false, or `None` when every
/// suffix up to [`MAX_COLLISION_SUFFIX`] is taken.
pub fn first_free_name(
    stem: &str,
    extension: Option<&str>,
    style: CollisionStyle,
    is_taken: impl Fn(&str) -> bool,
) -> Option<String> {
    (1..=MAX_COLLISION_SUFFIX)
        .map(|attempt| candidate_name(stem, extension, style, attempt))
        .find(|candidate| !is_taken(candidate))
}

/// Limit check for a PDF of `len` bytes: never empty, at most [`MAX_PDF_BYTES`].
pub fn check_pdf_size(len: usize) -> Result<(), AppError> {
    if len == 0 {
        return Err(AppError::validation("The PDF is empty."));
    }
    if len > MAX_PDF_BYTES {
        return Err(AppError::validation("The PDF is larger than 100 MB."));
    }
    Ok(())
}

/// Validates a PDF sent by the webview: size limits and the `%PDF-` header.
pub fn check_pdf_bytes(bytes: &[u8]) -> Result<(), AppError> {
    check_pdf_size(bytes.len())?;
    if !bytes.starts_with(PDF_SIGNATURE) {
        return Err(AppError::validation("The file is not a PDF."));
    }
    Ok(())
}

/// File extension for an allow-listed image MIME type.
pub fn image_extension(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        _ => "img",
    }
}

/// One `notacion-image://<uuid>` occurrence in Markdown (byte range + canonical id).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageReference {
    pub start: usize,
    pub end: usize,
    pub image_id: String,
}

/// Finds every well-formed `notacion-image://<uuid>` URI (scheme matched
/// case-insensitively). Malformed ids are ignored and left untouched.
pub fn find_image_references(markdown: &str) -> Vec<ImageReference> {
    let lower = markdown.to_ascii_lowercase();
    let mut references = Vec::new();
    let mut cursor = 0;
    while let Some(offset) = lower[cursor..].find(IMAGE_URI_PREFIX) {
        let start = cursor + offset;
        let id_start = start + IMAGE_URI_PREFIX.len();
        let id_end = id_start + UUID_LENGTH;
        cursor = id_start;
        let Some(raw_id) = markdown.get(id_start..id_end) else {
            continue;
        };
        let Some(image_id) = text_rules::parse_uuid(raw_id) else {
            continue;
        };
        // `parse_uuid` trims; only accept the exact 36-character form.
        if raw_id.trim() != raw_id {
            continue;
        }
        references.push(ImageReference {
            start,
            end: id_end,
            image_id,
        });
        cursor = id_end;
    }
    references
}

/// Rewrites image URIs in the exported copy. `resolve` maps an image id to
/// its relative path (`assets/<file>`); `None` leaves the original URI.
pub fn rewrite_image_links(
    markdown: &str,
    references: &[ImageReference],
    resolve: impl Fn(&str) -> Option<String>,
) -> String {
    let mut output = String::with_capacity(markdown.len());
    let mut last = 0;
    for reference in references {
        if let Some(relative) = resolve(&reference.image_id) {
            output.push_str(&markdown[last..reference.start]);
            output.push_str(&relative);
            last = reference.end;
        }
    }
    output.push_str(&markdown[last..]);
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    const ID: &str = "3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f";

    #[test]
    fn sanitizes_separators_reserved_and_control_characters() {
        assert_eq!(
            sanitize_file_stem("a/b\\c:d*e?f\"g<h>i|j"),
            "a b c d e f g h i j"
        );
        assert_eq!(sanitize_file_stem("line\nbreak\ttab"), "line break tab");
        assert_eq!(sanitize_file_stem("  ..hidden.  "), "hidden");
        assert_eq!(sanitize_file_stem("../../etc/passwd"), "etc passwd");
        assert_eq!(sanitize_file_stem("Plan de viaje ñ ✈"), "Plan de viaje ñ ✈");
    }

    #[test]
    fn falls_back_when_nothing_is_left() {
        assert_eq!(sanitize_file_stem(""), FALLBACK_FILE_STEM);
        assert_eq!(sanitize_file_stem(" / ? . "), FALLBACK_FILE_STEM);
    }

    #[test]
    fn bounds_length_in_characters() {
        let long = "é".repeat(300);
        assert_eq!(
            sanitize_file_stem(&long).chars().count(),
            MAX_FILE_STEM_CHARS
        );
    }

    #[test]
    fn suffixes_windows_reserved_names() {
        assert_eq!(sanitize_file_stem("con"), "con_");
        assert_eq!(sanitize_file_stem("LPT1"), "LPT1_");
        assert_eq!(sanitize_file_stem("aux.notes"), "aux.notes_");
        assert_eq!(sanitize_file_stem("console"), "console");
    }

    #[test]
    fn resolves_collisions_with_suffixes() {
        let taken: HashSet<&str> = ["plan.md", "plan (2).md"].into_iter().collect();
        let name = first_free_name("plan", Some("md"), CollisionStyle::Parenthesized, |c| {
            taken.contains(c)
        });
        assert_eq!(name.as_deref(), Some("plan (3).md"));
        assert_eq!(
            first_free_name("Work", None, CollisionStyle::Parenthesized, |_| false).as_deref(),
            Some("Work")
        );
        let hyphen = first_free_name(ID, Some("png"), CollisionStyle::Hyphenated, |c| {
            c == format!("{ID}.png")
        });
        assert_eq!(hyphen, Some(format!("{ID}-2.png")));
        assert_eq!(
            first_free_name("x", None, CollisionStyle::Parenthesized, |_| true),
            None
        );
    }

    #[test]
    fn names_pdf_files_with_the_same_collision_rules() {
        assert_eq!(
            candidate_name(
                "Plan",
                Some(PDF_EXTENSION),
                CollisionStyle::Parenthesized,
                1
            ),
            "Plan.pdf"
        );
        let taken: HashSet<&str> = ["plan.pdf"].into_iter().collect();
        let name = first_free_name(
            &sanitize_file_stem("plan: v2?"),
            Some(PDF_EXTENSION),
            CollisionStyle::Parenthesized,
            |candidate| taken.contains(candidate),
        );
        assert_eq!(name.as_deref(), Some("plan v2.pdf"));
        let name = first_free_name(
            "plan",
            Some(PDF_EXTENSION),
            CollisionStyle::Parenthesized,
            |c| taken.contains(c),
        );
        assert_eq!(name.as_deref(), Some("plan (2).pdf"));
    }

    #[test]
    fn accepts_only_bounded_pdf_bytes() {
        assert!(check_pdf_bytes(b"%PDF-1.3\n%%EOF").is_ok());
        let not_pdf = check_pdf_bytes(b"<html>%PDF-").expect_err("signature");
        assert_eq!(not_pdf.code, crate::ipc::error::ErrorCode::ValidationFailed);
        assert!(check_pdf_bytes(b"%PDF").is_err());
        assert!(check_pdf_bytes(b"").is_err());
        assert!(check_pdf_size(MAX_PDF_BYTES).is_ok());
        assert_eq!(
            check_pdf_size(MAX_PDF_BYTES + 1)
                .expect_err("too large")
                .code,
            crate::ipc::error::ErrorCode::ValidationFailed
        );
    }

    #[test]
    fn maps_mime_types_to_extensions() {
        assert_eq!(image_extension("image/png"), "png");
        assert_eq!(image_extension("image/jpeg"), "jpg");
        assert_eq!(image_extension("image/gif"), "gif");
        assert_eq!(image_extension("image/webp"), "webp");
    }

    #[test]
    fn finds_only_well_formed_image_uris() {
        let upper = ID.to_uppercase();
        let markdown = format!(
            "![a](notacion-image://{ID}) text ![b](NOTACION-IMAGE://{upper} \"t\") \
             ![c](notacion-image://not-a-uuid) notacion-image://"
        );
        let references = find_image_references(&markdown);
        assert_eq!(references.len(), 2);
        assert_eq!(references[0].image_id, ID);
        assert_eq!(references[1].image_id, ID);
        assert_eq!(
            &markdown[references[0].start..references[0].end],
            format!("notacion-image://{ID}")
        );
    }

    #[test]
    fn rewrites_resolved_links_and_keeps_missing_ones() {
        let missing = "11111111-2222-4333-8444-555555555555";
        let markdown =
            format!("# T\n\n![](notacion-image://{ID})\n![x](notacion-image://{missing})\n");
        let references = find_image_references(&markdown);
        let rewritten = rewrite_image_links(&markdown, &references, |id| {
            (id == ID).then(|| format!("assets/{id}.png"))
        });
        assert_eq!(
            rewritten,
            format!("# T\n\n![](assets/{ID}.png)\n![x](notacion-image://{missing})\n")
        );
        assert_eq!(rewrite_image_links("plain", &[], |_| None), "plain");
    }
}
