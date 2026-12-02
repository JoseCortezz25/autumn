//! Wiki-link grammar (`[[Title]]`, `[[Title|alias]]`), normalization, rename
//! rewriting, and backlink snippets (which leave out the fence lines of
//! column layouts, `:::: columns` / `::: column` / `:::`). Pure functions; the authoritative rules
//! live in `docs/contracts/notes-contract.md` §9 and are asserted against the
//! shared vectors in `docs/contracts/wikilink-vectors.json` (also used by the
//! MCP server and the editor). Offsets are UTF-8 byte offsets.

use std::borrow::Cow;

use super::domain::MAX_NOTE_TITLE_CHARS;

/// At most this many links per note are indexed (the first ones in the text).
pub const MAX_LINKS_PER_NOTE: usize = 1000;
/// A link target longer than this can never match a title, so it is not a link.
pub const MAX_LINK_TARGET_CHARS: usize = MAX_NOTE_TITLE_CHARS;
pub const SNIPPET_CHARS_BEFORE: usize = 60;
pub const SNIPPET_CHARS_AFTER: usize = 80;

const ELLIPSIS: &str = "…";

/// One `[[...]]` occurrence. Ranges are byte offsets into the scanned text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WikiLink {
    /// Offset of the first `[`.
    pub from: usize,
    /// Offset just after the closing `]]`.
    pub to: usize,
    /// Raw (untrimmed) target segment between `[[` and `|`/`]]`.
    pub target_from: usize,
    pub target_to: usize,
    /// Trimmed target text as written.
    pub target: String,
    /// Trimmed alias, `None` when absent or blank.
    pub alias: Option<String>,
}

impl WikiLink {
    /// Normalized key used for resolution.
    pub fn key(&self) -> String {
        normalize_link_key(&self.target)
    }
}

/// `normalize(text)`: trim (Unicode `White_Space`) then Unicode lowercase.
pub fn normalize_link_key(text: &str) -> String {
    text.trim().to_lowercase()
}

/// True when `title` can be the target of a link (no `[`, `]` or `|`).
pub fn is_linkable_title(title: &str) -> bool {
    !title.contains(['[', ']', '|'])
}

#[derive(Clone, Copy)]
pub(crate) struct Fence {
    marker: u8,
    length: usize,
}

/// Leading fence marker of `line`: (marker byte, run length, text after the run).
fn fence_marker(line: &str) -> Option<(u8, usize, &str)> {
    let bytes = line.as_bytes();
    let indent = bytes.iter().take_while(|byte| **byte == b' ').count();
    if indent > 3 {
        return None;
    }
    let marker = *bytes.get(indent)?;
    if marker != b'`' && marker != b'~' {
        return None;
    }
    let run = bytes[indent..]
        .iter()
        .take_while(|byte| **byte == marker)
        .count();
    if run < 3 {
        return None;
    }
    Some((marker, run, &line[indent + run..]))
}

pub(crate) fn fence_open(line: &str) -> Option<Fence> {
    let (marker, length, info) = fence_marker(line)?;
    if marker == b'`' && info.contains('`') {
        return None;
    }
    Some(Fence { marker, length })
}

pub(crate) fn closes_fence(line: &str, fence: Fence) -> bool {
    fence_marker(line).is_some_and(|(marker, length, rest)| {
        marker == fence.marker
            && length >= fence.length
            && rest.trim_matches([' ', '\t']).is_empty()
    })
}

fn backtick_run(bytes: &[u8], start: usize) -> usize {
    bytes[start..]
        .iter()
        .take_while(|byte| **byte == b'`')
        .count()
}

/// Start of the next run of exactly `length` backticks at or after `from`.
fn closing_backticks(bytes: &[u8], from: usize, length: usize) -> Option<usize> {
    let mut index = from;
    while index < bytes.len() {
        if bytes[index] == b'`' {
            let run = backtick_run(bytes, index);
            if run == length {
                return Some(index);
            }
            index += run;
        } else {
            index += 1;
        }
    }
    None
}

fn find_closing_brackets(bytes: &[u8], from: usize) -> Option<usize> {
    (from..bytes.len().saturating_sub(1))
        .find(|&index| bytes[index] == b']' && bytes[index + 1] == b']')
}

/// Parses the link starting at `start` (where `[[` is), if valid.
fn parse_link(line: &str, start: usize, base: usize) -> Option<WikiLink> {
    let bytes = line.as_bytes();
    let close = find_closing_brackets(bytes, start + 2)?;
    let inner = &line[start + 2..close];
    if inner.contains(['[', ']']) {
        return None;
    }
    let (target_raw, alias_raw) = match inner.find('|') {
        Some(pipe) => (&inner[..pipe], Some(&inner[pipe + 1..])),
        None => (inner, None),
    };
    let target = target_raw.trim();
    let length = target.chars().count();
    if length == 0 || length > MAX_LINK_TARGET_CHARS || target.chars().any(char::is_control) {
        return None;
    }
    let alias = alias_raw
        .map(str::trim)
        .filter(|alias| !alias.is_empty())
        .map(str::to_owned);
    Some(WikiLink {
        from: base + start,
        to: base + close + 2,
        target_from: base + start + 2,
        target_to: base + start + 2 + target_raw.len(),
        target: target.to_owned(),
        alias,
    })
}

/// Scans one line outside fenced code; `base` is the line's offset.
fn scan_line(line: &str, base: usize, links: &mut Vec<WikiLink>) {
    let bytes = line.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'\\'
                if bytes
                    .get(index + 1)
                    .is_some_and(|next| next.is_ascii_punctuation()) =>
            {
                index += 2;
            }
            b'`' => {
                let run = backtick_run(bytes, index);
                index = match closing_backticks(bytes, index + run, run) {
                    Some(close) => close + run,
                    None => index + run,
                };
            }
            b'[' if bytes.get(index + 1) == Some(&b'[') => match parse_link(line, index, base) {
                Some(link) => {
                    index = link.to - base;
                    links.push(link);
                }
                None => index += 1,
            },
            _ => index += 1,
        }
    }
}

/// Every wiki-link in `text`, in document order (no cap).
pub fn extract_links(text: &str) -> Vec<WikiLink> {
    let mut links = Vec::new();
    let mut fence: Option<Fence> = None;
    let mut offset = 0;
    for raw_line in text.split('\n') {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        match fence {
            Some(open) => {
                if closes_fence(line, open) {
                    fence = None;
                }
            }
            None => {
                if let Some(open) = fence_open(line) {
                    fence = Some(open);
                } else {
                    scan_line(raw_line, offset, &mut links);
                }
            }
        }
        offset += raw_line.len() + 1;
    }
    links
}

/// The links that get indexed: the first `MAX_LINKS_PER_NOTE`.
pub fn indexed_links(text: &str) -> Vec<WikiLink> {
    let mut links = extract_links(text);
    links.truncate(MAX_LINKS_PER_NOTE);
    links
}

/// Replaces the target of every link whose key equals `normalize(old_title)`
/// with `new_title`, keeping `[[`, any `|alias` part and `]]` verbatim.
pub fn rewrite_links(text: &str, old_title: &str, new_title: &str) -> String {
    let old_key = normalize_link_key(old_title);
    let mut result = String::with_capacity(text.len());
    let mut cursor = 0;
    for link in extract_links(text) {
        if link.key() != old_key {
            continue;
        }
        result.push_str(&text[cursor..link.target_from]);
        result.push_str(new_title);
        cursor = link.target_to;
    }
    result.push_str(&text[cursor..]);
    result
}

fn is_blank(character: char) -> bool {
    character == ' ' || character == '\t'
}

/// `40%`, `12.5%`: a column width the editor honors.
fn is_percent_width(value: &str) -> bool {
    let Some(number) = value.strip_suffix('%') else {
        return false;
    };
    let (whole, fraction) = match number.split_once('.') {
        Some((whole, fraction)) => (whole, Some(fraction)),
        None => (number, None),
    };
    let is_digits = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    is_digits(whole) && whole.len() <= 3 && fraction.is_none_or(is_digits)
}

/// `{.columns}`, `{.column}` or `{.column width="40%"}` (Pandoc attributes).
fn is_column_attributes(text: &str) -> bool {
    let Some(inner) = text
        .strip_prefix('{')
        .and_then(|rest| rest.strip_suffix('}'))
    else {
        return false;
    };
    let inner = inner.trim_matches(is_blank);
    if inner == ".columns" || inner == ".column" {
        return true;
    }
    let Some(attributes) = inner.strip_prefix(".column") else {
        return false;
    };
    if !attributes.starts_with(is_blank) {
        return false;
    }
    let Some(value) = attributes
        .trim_start_matches(is_blank)
        .strip_prefix("width")
    else {
        return false;
    };
    let Some(value) = value.trim_start_matches(is_blank).strip_prefix('=') else {
        return false;
    };
    let value = value.trim_start_matches(is_blank);
    let value = value
        .strip_prefix('"')
        .and_then(|quoted| quoted.strip_suffix('"'))
        .unwrap_or(value);
    is_percent_width(value)
}

/// A fence line of a column layout: `::::`, `::: columns`, `::: column`,
/// `::: {.column width="40%"}` (3 or more colons). Always ASCII.
pub fn is_column_fence_line(line: &str) -> bool {
    let colons = line.bytes().take_while(|&byte| byte == b':').count();
    if colons < 3 {
        return false;
    }
    let rest = line[colons..].trim_matches(is_blank);
    rest.is_empty() || rest == "columns" || rest == "column" || is_column_attributes(rest)
}

/// `text` with every column fence line blanked (same byte length, so offsets
/// into `text` stay valid).
fn without_column_fences(text: &str) -> Cow<'_, str> {
    if !text.contains(":::") {
        return Cow::Borrowed(text);
    }
    let mut result = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let content = line.strip_suffix('\n').unwrap_or(line);
        let content = content.strip_suffix('\r').unwrap_or(content);
        if is_column_fence_line(content) {
            result.extend(std::iter::repeat_n(' ', content.len()));
            result.push_str(&line[content.len()..]);
        } else {
            result.push_str(line);
        }
    }
    Cow::Owned(result)
}

/// Excerpt of `text` around the byte range `from..to` (a link), without the
/// fence lines of column layouts.
pub fn snippet_around(text: &str, from: usize, to: usize) -> String {
    let text = without_column_fences(text);
    let text = text.as_ref();
    let start = text[..from]
        .char_indices()
        .rev()
        .nth(SNIPPET_CHARS_BEFORE - 1)
        .map_or(0, |(index, _)| index);
    let end = text[to..]
        .char_indices()
        .nth(SNIPPET_CHARS_AFTER)
        .map_or(text.len(), |(index, _)| to + index);
    let excerpt = text[start..end]
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let prefix = if start > 0 { ELLIPSIS } else { "" };
    let suffix = if end < text.len() { ELLIPSIS } else { "" };
    format!("{prefix}{excerpt}{suffix}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const VECTORS_JSON: &str = include_str!("../../../../docs/contracts/wikilink-vectors.json");

    fn vectors() -> Value {
        serde_json::from_str(VECTORS_JSON).expect("wikilink-vectors.json is valid JSON")
    }

    fn text<'a>(value: &'a Value, key: &str) -> &'a str {
        value[key]
            .as_str()
            .unwrap_or_else(|| panic!("missing string {key}"))
    }

    #[test]
    fn extraction_matches_shared_vectors() {
        let vectors = vectors();
        for case in vectors["extract"].as_array().expect("extract cases") {
            let content = text(case, "content");
            let actual: Vec<Value> = extract_links(content)
                .iter()
                .map(|link| {
                    serde_json::json!({
                        "raw": &content[link.from..link.to],
                        "target": link.target,
                        "alias": link.alias,
                    })
                })
                .collect();
            assert_eq!(
                Value::Array(actual),
                case["links"],
                "case {:?}",
                text(case, "name")
            );
        }
    }

    #[test]
    fn normalization_matches_shared_vectors() {
        for case in vectors()["normalize"].as_array().expect("normalize cases") {
            assert_eq!(
                normalize_link_key(text(case, "input")),
                text(case, "key"),
                "input {:?}",
                text(case, "input")
            );
        }
    }

    #[test]
    fn rewrite_matches_shared_vectors() {
        for case in vectors()["rewrite"].as_array().expect("rewrite cases") {
            assert_eq!(
                rewrite_links(
                    text(case, "content"),
                    text(case, "oldTitle"),
                    text(case, "newTitle")
                ),
                text(case, "expected"),
                "case {:?}",
                text(case, "name")
            );
        }
    }

    #[test]
    fn target_ranges_point_at_the_raw_target() {
        let content = "x [[ Old |a]] y";
        let link = &extract_links(content)[0];
        assert_eq!(&content[link.target_from..link.target_to], " Old ");
        assert_eq!(link.key(), "old");
    }

    #[test]
    fn index_keeps_only_the_first_links() {
        let content = "[[A]] ".repeat(MAX_LINKS_PER_NOTE + 5);
        assert_eq!(extract_links(&content).len(), MAX_LINKS_PER_NOTE + 5);
        assert_eq!(indexed_links(&content).len(), MAX_LINKS_PER_NOTE);
    }

    #[test]
    fn linkable_titles_exclude_link_syntax() {
        assert!(is_linkable_title("Plan #2"));
        assert!(!is_linkable_title("A|B"));
        assert!(!is_linkable_title("[draft]"));
    }

    #[test]
    fn snippet_is_bounded_and_collapses_whitespace() {
        let content = format!(
            "{}\n\nsee [[Target]] here\n{}",
            "a".repeat(100),
            "b".repeat(100)
        );
        let link = &extract_links(&content)[0];
        let snippet = snippet_around(&content, link.from, link.to);
        assert!(snippet.starts_with('…') && snippet.ends_with('…'));
        assert!(snippet.contains("see [[Target]] here"));
        assert!(!snippet.contains('\n'));
        assert_eq!(snippet_around("[[A]]", 0, 5), "[[A]]");
        let unicode = "é".repeat(70) + "[[A]]";
        let link = &extract_links(&unicode)[0];
        assert_eq!(
            snippet_around(&unicode, link.from, link.to),
            format!("…{}[[A]]", "é".repeat(60))
        );
    }

    #[test]
    fn snippet_leaves_out_column_fences() {
        let content = ":::: columns\r\n::: {.column width=\"40%\"}\r\nLeft with [[Target]]\r\n:::\r\n::: column\r\nRight\r\n:::\r\n::::\r\n";
        let link = &extract_links(content)[0];
        assert_eq!(
            snippet_around(content, link.from, link.to),
            "Left with [[Target]] Right"
        );
        // Other colon lines are text.
        let other = "::: note\n[[A]] and a::: b\n";
        let link = &extract_links(other)[0];
        assert_eq!(
            snippet_around(other, link.from, link.to),
            "::: note [[A]] and a::: b"
        );
    }

    #[test]
    fn column_fence_lines_follow_the_editor_grammar() {
        for line in [
            ":::",
            "::::::  ",
            ":::: columns",
            "::: {.columns}",
            "::: column",
            ":::column",
            "::: { .column }",
            "::: {.column width=\"40%\"}",
            "::: {.column width=12.5%}",
        ] {
            assert!(is_column_fence_line(line), "{line}");
        }
        for line in [
            "::",
            " :::",
            "::: note",
            "::: {.column width=\"5cm\"}",
            "::: {.columns .wide}",
            "::: {.column width=\"1000%\"}",
            "::: column x",
        ] {
            assert!(!is_column_fence_line(line), "{line}");
        }
    }
}
