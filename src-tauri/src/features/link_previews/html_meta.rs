//! A small, careful scanner for the few things a link preview reads from a
//! page's `<head>`: `<title>`, `<meta property="og:title">` and
//! `<link rel~="icon">`. It never builds a DOM and never runs anything; it
//! skips comments, scripts, styles and inline SVG so text inside them is
//! never mistaken for a tag, and stops at `</head>` or `<body>`.

/// Longest page title kept, in characters.
pub const MAX_TITLE_CHARS: usize = 200;

/// Most icon links kept from one page.
const MAX_ICON_LINKS: usize = 8;

/// Elements whose content is raw text (never tags).
const RAW_TEXT_ELEMENTS: &[&str] = &["script", "style", "template", "textarea", "noscript", "svg"];

/// An icon a page declares (`<link rel~="icon">`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IconLink {
    pub href: String,
    /// The `type` attribute, lowercase.
    pub mime: Option<String>,
}

impl IconLink {
    /// SVG icons are never used (they are documents, not images).
    pub fn is_svg(&self) -> bool {
        let path = self.href.split(['?', '#']).next().unwrap_or("");
        self.mime.as_deref() == Some("image/svg+xml")
            || path.to_ascii_lowercase().ends_with(".svg")
            || self
                .href
                .trim_start()
                .to_ascii_lowercase()
                .starts_with("data:")
    }
}

/// What the scanner found (raw values, entities decoded).
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct PageMeta {
    pub og_title: Option<String>,
    pub title: Option<String>,
    pub icons: Vec<IconLink>,
}

impl PageMeta {
    /// The title to show: `og:title`, then `<title>`, cleaned.
    pub fn best_title(&self) -> Option<String> {
        self.og_title
            .as_deref()
            .and_then(clean_title)
            .or_else(|| self.title.as_deref().and_then(clean_title))
    }
}

struct Attribute {
    name: String,
    value: String,
}

/// Scans `html` (already cut to the preview's byte limit).
pub fn extract_page_meta(html: &str) -> PageMeta {
    let bytes = html.as_bytes();
    let mut meta = PageMeta::default();
    let mut at = 0;
    while let Some(offset) = find_byte(bytes, at, b'<') {
        at = offset;
        let rest = &bytes[at..];
        if rest.starts_with(b"<!--") {
            at = find(bytes, at + 4, b"-->").map_or(bytes.len(), |end| end + 3);
            continue;
        }
        if rest.starts_with(b"<!") || rest.starts_with(b"<?") {
            at = find_byte(bytes, at, b'>').map_or(bytes.len(), |end| end + 1);
            continue;
        }
        if rest.starts_with(b"</") {
            let (name, after) = read_name(bytes, at + 2);
            if name == "head" {
                break;
            }
            at = find_byte(bytes, after, b'>').map_or(bytes.len(), |end| end + 1);
            continue;
        }
        let (name, after) = read_name(bytes, at + 1);
        if name.is_empty() {
            at += 1;
            continue;
        }
        let (attributes, tag_end) = read_attributes(bytes, after);
        at = tag_end;
        match name.as_str() {
            "body" => break,
            "title" => {
                let (text, next) = raw_text(bytes, at, "title");
                if meta.title.is_none() {
                    meta.title = Some(decode_entities(&text));
                }
                at = next;
            }
            "meta" => read_meta(&attributes, &mut meta),
            "link" => read_link(&attributes, &mut meta),
            raw if RAW_TEXT_ELEMENTS.contains(&raw) => {
                at = raw_text(bytes, at, raw).1;
            }
            _ => {}
        }
    }
    meta
}

fn attribute<'a>(attributes: &'a [Attribute], name: &str) -> Option<&'a str> {
    attributes
        .iter()
        .find(|attribute| attribute.name == name)
        .map(|attribute| attribute.value.as_str())
}

fn read_meta(attributes: &[Attribute], meta: &mut PageMeta) {
    if meta.og_title.is_some() {
        return;
    }
    let key = attribute(attributes, "property").or_else(|| attribute(attributes, "name"));
    if key.is_some_and(|key| key.trim().eq_ignore_ascii_case("og:title"))
        && let Some(content) = attribute(attributes, "content")
    {
        meta.og_title = Some(content.to_owned());
    }
}

fn read_link(attributes: &[Attribute], meta: &mut PageMeta) {
    if meta.icons.len() >= MAX_ICON_LINKS {
        return;
    }
    let is_icon = attribute(attributes, "rel").is_some_and(|rel| {
        rel.split_ascii_whitespace()
            .any(|token| token.eq_ignore_ascii_case("icon"))
    });
    let href = attribute(attributes, "href").map(str::trim);
    if let (true, Some(href)) = (is_icon, href)
        && !href.is_empty()
    {
        meta.icons.push(IconLink {
            href: href.to_owned(),
            mime: attribute(attributes, "type").map(|mime| mime.trim().to_ascii_lowercase()),
        });
    }
}

fn find_byte(bytes: &[u8], from: usize, byte: u8) -> Option<usize> {
    bytes
        .get(from..)?
        .iter()
        .position(|candidate| *candidate == byte)
        .map(|offset| from + offset)
}

fn find(bytes: &[u8], from: usize, needle: &[u8]) -> Option<usize> {
    bytes
        .get(from..)?
        .windows(needle.len())
        .position(|window| window == needle)
        .map(|offset| from + offset)
}

fn find_ignore_case(bytes: &[u8], from: usize, needle: &[u8]) -> Option<usize> {
    bytes
        .get(from..)?
        .windows(needle.len())
        .position(|window| window.eq_ignore_ascii_case(needle))
        .map(|offset| from + offset)
}

fn is_name_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'-' || byte == b':' || byte == b'_'
}

/// A tag name (lowercase) starting at `from`, and where it ends.
fn read_name(bytes: &[u8], from: usize) -> (String, usize) {
    let mut end = from;
    while end < bytes.len() && is_name_byte(bytes[end]) {
        end += 1;
    }
    let name = String::from_utf8_lossy(&bytes[from.min(end)..end]).to_ascii_lowercase();
    (name, end)
}

/// The attributes of a start tag from `from` to its `>`, and where the tag ends.
fn read_attributes(bytes: &[u8], from: usize) -> (Vec<Attribute>, usize) {
    let mut attributes = Vec::new();
    let mut at = from;
    loop {
        while at < bytes.len() && (bytes[at].is_ascii_whitespace() || bytes[at] == b'/') {
            at += 1;
        }
        if at >= bytes.len() {
            return (attributes, bytes.len());
        }
        if bytes[at] == b'>' {
            return (attributes, at + 1);
        }
        let name_start = at;
        while at < bytes.len()
            && !bytes[at].is_ascii_whitespace()
            && !matches!(bytes[at], b'=' | b'>' | b'/')
        {
            at += 1;
        }
        let name = String::from_utf8_lossy(&bytes[name_start..at]).to_ascii_lowercase();
        while at < bytes.len() && bytes[at].is_ascii_whitespace() {
            at += 1;
        }
        let mut value = String::new();
        if at < bytes.len() && bytes[at] == b'=' {
            at += 1;
            while at < bytes.len() && bytes[at].is_ascii_whitespace() {
                at += 1;
            }
            if at < bytes.len() && matches!(bytes[at], b'"' | b'\'') {
                let quote = bytes[at];
                let value_end = find_byte(bytes, at + 1, quote).unwrap_or(bytes.len());
                value = decode_entities(&String::from_utf8_lossy(&bytes[at + 1..value_end]));
                at = (value_end + 1).min(bytes.len());
            } else {
                let value_start = at;
                while at < bytes.len() && !bytes[at].is_ascii_whitespace() && bytes[at] != b'>' {
                    at += 1;
                }
                value = decode_entities(&String::from_utf8_lossy(&bytes[value_start..at]));
            }
        }
        if !name.is_empty() {
            attributes.push(Attribute { name, value });
        }
    }
}

/// The text of a raw-text element from `from` up to its closing tag, and
/// where scanning resumes (after the closing tag, or the end).
fn raw_text(bytes: &[u8], from: usize, name: &str) -> (String, usize) {
    let closing = format!("</{name}");
    match find_ignore_case(bytes, from, closing.as_bytes()) {
        Some(end) => {
            let text = String::from_utf8_lossy(&bytes[from..end]).into_owned();
            let resume = find_byte(bytes, end, b'>').map_or(bytes.len(), |gt| gt + 1);
            (text, resume)
        }
        None => (
            String::from_utf8_lossy(&bytes[from.min(bytes.len())..]).into_owned(),
            bytes.len(),
        ),
    }
}

/// Named character references common in page titles.
const NAMED_ENTITIES: &[(&str, char)] = &[
    ("amp", '&'),
    ("lt", '<'),
    ("gt", '>'),
    ("quot", '"'),
    ("apos", '\''),
    ("nbsp", '\u{a0}'),
    ("ndash", '–'),
    ("mdash", '—'),
    ("hellip", '…'),
    ("lsquo", '‘'),
    ("rsquo", '’'),
    ("ldquo", '“'),
    ("rdquo", '”'),
    ("laquo", '«'),
    ("raquo", '»'),
    ("middot", '·'),
    ("bull", '•'),
    ("copy", '©'),
    ("reg", '®'),
    ("trade", '™'),
    ("euro", '€'),
    ("pound", '£'),
    ("yen", '¥'),
    ("cent", '¢'),
    ("deg", '°'),
    ("times", '×'),
    ("divide", '÷'),
    ("iexcl", '¡'),
    ("iquest", '¿'),
    ("aacute", 'á'),
    ("eacute", 'é'),
    ("iacute", 'í'),
    ("oacute", 'ó'),
    ("uacute", 'ú'),
    ("ntilde", 'ñ'),
    ("Aacute", 'Á'),
    ("Eacute", 'É'),
    ("Iacute", 'Í'),
    ("Oacute", 'Ó'),
    ("Uacute", 'Ú'),
    ("Ntilde", 'Ñ'),
    ("uuml", 'ü'),
    ("ouml", 'ö'),
    ("auml", 'ä'),
    ("Uuml", 'Ü'),
    ("Ouml", 'Ö'),
    ("Auml", 'Ä'),
    ("szlig", 'ß'),
    ("ccedil", 'ç'),
];

/// Longest reference body looked at after `&` (`#x10FFFF`, `hellip`...).
const MAX_ENTITY_CHARS: usize = 10;

/// Decodes HTML character references; unknown or invalid ones stay literal.
pub fn decode_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        let decoded = after
            .char_indices()
            .take(MAX_ENTITY_CHARS + 1)
            .find(|(_, character)| *character == ';')
            .and_then(|(semicolon, _)| {
                decode_reference(&after[..semicolon]).map(|character| (character, semicolon))
            });
        match decoded {
            Some((character, semicolon)) => {
                out.push(character);
                rest = &after[semicolon + 1..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

fn decode_reference(body: &str) -> Option<char> {
    if let Some(number) = body.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16).ok()?,
            None => number.parse::<u32>().ok()?,
        };
        return char::from_u32(code).filter(|character| *character != '\0');
    }
    NAMED_ENTITIES
        .iter()
        .find(|(name, _)| *name == body)
        .map(|(_, character)| *character)
}

/// A title as shown: control characters removed, whitespace collapsed,
/// trimmed and capped at `MAX_TITLE_CHARS`. `None` when nothing is left.
pub fn clean_title(raw: &str) -> Option<String> {
    let collapsed = raw
        .split(|character: char| character.is_whitespace() || character.is_control())
        .filter(|word| !word.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if collapsed.is_empty() {
        return None;
    }
    Some(collapsed.chars().take(MAX_TITLE_CHARS).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_title_og_title_and_icons_from_the_head() {
        let html = r#"<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8">
  <title> Plain   title &amp; more </title>
  <meta property="og:title" content="Open Graph &quot;Title&quot;">
  <link rel="stylesheet" href="/site.css">
  <link rel="shortcut icon" href="/favicon.ico" type="image/x-icon">
  <link rel=icon href=/icon.png>
  <link rel="apple-touch-icon" href="/apple.png">
</head><body><title>Not this</title></body></html>"#;
        let meta = extract_page_meta(html);
        assert_eq!(meta.title.as_deref(), Some(" Plain   title & more "));
        assert_eq!(meta.og_title.as_deref(), Some("Open Graph \"Title\""));
        assert_eq!(meta.best_title().as_deref(), Some("Open Graph \"Title\""));
        assert_eq!(
            meta.icons,
            vec![
                IconLink {
                    href: "/favicon.ico".into(),
                    mime: Some("image/x-icon".into())
                },
                IconLink {
                    href: "/icon.png".into(),
                    mime: None
                },
            ]
        );
    }

    #[test]
    fn falls_back_to_the_title_and_accepts_name_og_title() {
        let meta = extract_page_meta("<head><TITLE>Docs\n  home</TITLE></head>");
        assert_eq!(meta.og_title, None);
        assert_eq!(meta.best_title().as_deref(), Some("Docs home"));

        let meta = extract_page_meta(r#"<meta name="OG:TITLE" content="By name"><title>t</title>"#);
        assert_eq!(meta.best_title().as_deref(), Some("By name"));

        let meta =
            extract_page_meta(r#"<meta property="og:title" content="   "><title>Kept</title>"#);
        assert_eq!(meta.best_title().as_deref(), Some("Kept"));
    }

    #[test]
    fn ignores_tags_inside_comments_scripts_styles_and_svg() {
        let html = r#"<head>
<!-- <title>Commented</title> -->
<script>var s = "<title>Script</title><link rel=icon href=/x.png>";</script>
<style>/* <meta property="og:title" content="Style"> */</style>
<svg><title>Icon label</title></svg>
<title>Real</title>
</head>"#;
        let meta = extract_page_meta(html);
        assert_eq!(meta.best_title().as_deref(), Some("Real"));
        assert!(meta.icons.is_empty());
    }

    #[test]
    fn stops_at_the_body_and_survives_truncated_markup() {
        let meta = extract_page_meta("<html><body><title>Late</title>");
        assert_eq!(meta.title, None);
        let meta = extract_page_meta("<head><title>Cut off");
        assert_eq!(meta.best_title().as_deref(), Some("Cut off"));
        let meta = extract_page_meta("<head><link rel=\"icon\" href=\"/a.png");
        assert_eq!(meta.icons.len(), 1);
        assert_eq!(extract_page_meta("<<<>>><"), PageMeta::default());
        assert_eq!(extract_page_meta(""), PageMeta::default());
    }

    #[test]
    fn svg_and_data_icons_are_recognized() {
        let svg = IconLink {
            href: "/icon.svg?v=2".into(),
            mime: None,
        };
        let typed = IconLink {
            href: "/icon".into(),
            mime: Some("image/svg+xml".into()),
        };
        let data = IconLink {
            href: "data:image/png;base64,AAAA".into(),
            mime: None,
        };
        let png = IconLink {
            href: "/icon.png".into(),
            mime: Some("image/png".into()),
        };
        assert!(svg.is_svg() && typed.is_svg() && data.is_svg());
        assert!(!png.is_svg());
    }

    #[test]
    fn decodes_named_and_numeric_references() {
        assert_eq!(decode_entities("A &amp; B &lt;3&gt;"), "A & B <3>");
        assert_eq!(decode_entities("&#39;quoted&#x27; &#X41;"), "'quoted' A");
        assert_eq!(decode_entities("Caf&eacute; &mdash; &hellip;"), "Café — …");
        assert_eq!(
            decode_entities("&unknown; & alone &#xD800; &#0;"),
            "&unknown; & alone &#xD800; &#0;"
        );
        assert_eq!(decode_entities("&amp"), "&amp");
        assert_eq!(decode_entities("ñ &ntilde;"), "ñ ñ");
    }

    #[test]
    fn cleans_and_caps_titles() {
        assert_eq!(clean_title("  a\t\n b\u{0} c  ").as_deref(), Some("a b c"));
        assert_eq!(clean_title(" \n\t "), None);
        let long = "x".repeat(MAX_TITLE_CHARS + 50);
        assert_eq!(
            clean_title(&long).map(|title| title.chars().count()),
            Some(MAX_TITLE_CHARS)
        );
        let accented = "é".repeat(MAX_TITLE_CHARS + 1);
        assert_eq!(
            clean_title(&accented).map(|title| title.chars().count()),
            Some(MAX_TITLE_CHARS)
        );
    }
}
