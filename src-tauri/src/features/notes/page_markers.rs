//! Page markers (contract §13): a line `<!-- page: <note-id> -->` in a parent
//! note's Markdown shows one of its child pages as a block. Pure functions;
//! the same grammar is implemented by the MCP server
//! (`mcp/src/features/notes/page-markers.ts`) and the block editor
//! (`src/features/notes/model/page-marker.ts`).
//!
//! A marker line is, after an optional trailing `\r`: `<!--`, optional
//! spaces/tabs, `page:`, optional spaces/tabs, a lowercase hyphenated UUID,
//! optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
//! indentation. Lines inside fenced code blocks are never markers.

use super::links::{Fence, closes_fence, fence_open};

/// The marker line writers produce for `note_id`.
pub fn page_marker(note_id: &str) -> String {
    format!("<!-- page: {note_id} -->")
}

pub(crate) fn is_lowercase_uuid(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte),
        })
}

/// The note id a line names when it is a page marker (`line` has no `\n`).
pub fn parse_page_marker_line(line: &str) -> Option<&str> {
    let line = line.strip_suffix('\r').unwrap_or(line);
    let rest = line
        .trim_end_matches([' ', '\t'])
        .strip_prefix("<!--")?
        .trim_start_matches([' ', '\t'])
        .strip_prefix("page:")?
        .strip_suffix("-->")?
        .trim_matches([' ', '\t']);
    is_lowercase_uuid(rest).then_some(rest)
}

struct ScannedLine<'a> {
    /// The line with its line break (if any).
    text: &'a str,
    /// The id of the page marker on this line (outside fenced code).
    marker: Option<&'a str>,
}

impl ScannedLine<'_> {
    fn is_blank(&self) -> bool {
        self.text.trim_matches([' ', '\t', '\r', '\n']).is_empty()
    }

    fn has_line_break(&self) -> bool {
        self.text.ends_with('\n')
    }
}

/// The lines of `content`, and whether it ends inside an unclosed fence.
fn scan(content: &str) -> (Vec<ScannedLine<'_>>, bool) {
    let mut lines = Vec::new();
    let mut fence: Option<Fence> = None;
    for text in content.split_inclusive('\n') {
        let body = text.strip_suffix('\n').unwrap_or(text);
        let body = body.strip_suffix('\r').unwrap_or(body);
        let marker = match fence {
            Some(open) => {
                if closes_fence(body, open) {
                    fence = None;
                }
                None
            }
            None => {
                fence = fence_open(body);
                if fence.is_some() {
                    None
                } else {
                    parse_page_marker_line(body)
                }
            }
        };
        lines.push(ScannedLine { text, marker });
    }
    (lines, fence.is_some())
}

/// Ids named by the page markers of `content`, in document order.
#[cfg(test)]
pub fn page_marker_ids(content: &str) -> Vec<&str> {
    scan(content)
        .0
        .into_iter()
        .filter_map(|line| line.marker)
        .collect()
}

#[cfg(test)]
pub fn has_page_marker(content: &str, note_id: &str) -> bool {
    page_marker_ids(content).contains(&note_id)
}

fn line_ending_of(content: &str) -> &'static str {
    if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

fn trailing_line_breaks(content: &str) -> usize {
    let mut count = 0;
    let mut rest = content;
    while let Some(before) = rest.strip_suffix('\n') {
        count += 1;
        rest = before.strip_suffix('\r').unwrap_or(before);
    }
    count
}

/// `content` with a marker for `note_id` appended after a blank line, or
/// `None` when it already has one or ends inside an unclosed code fence (the
/// marker would be code).
pub fn append_page_marker(content: &str, note_id: &str) -> Option<String> {
    let (lines, ends_in_fence) = scan(content);
    if ends_in_fence || lines.iter().any(|line| line.marker == Some(note_id)) {
        return None;
    }
    let ending = line_ending_of(content);
    let separator = if content.is_empty() {
        String::new()
    } else {
        match trailing_line_breaks(content) {
            0 => ending.repeat(2),
            1 => ending.to_owned(),
            _ => String::new(),
        }
    };
    Some(format!("{content}{separator}{}", page_marker(note_id)))
}

/// `content` without its marker lines for `note_id`, or `None` when it has
/// none. When a removed line has a blank line (or the end of the note) after
/// it, one blank line around it goes too (the one before it, or the one after
/// it when it was the first line), so the blocks around keep a single blank
/// line. A removed last line without a line break takes the line break
/// before it.
pub fn remove_page_markers(content: &str, note_id: &str) -> Option<String> {
    let (lines, _) = scan(content);
    if !lines.iter().any(|line| line.marker == Some(note_id)) {
        return None;
    }
    let mut kept: Vec<&ScannedLine<'_>> = Vec::with_capacity(lines.len());
    let mut removed_unterminated_last = false;
    let mut skips_next_line = false;
    for (index, line) in lines.iter().enumerate() {
        if skips_next_line {
            // A blank line (never a marker) right after a removed first line.
            skips_next_line = false;
            continue;
        }
        if line.marker != Some(note_id) {
            kept.push(line);
            continue;
        }
        let next = lines.get(index + 1);
        if next.is_none_or(ScannedLine::is_blank) {
            match kept.last() {
                Some(previous) if previous.is_blank() => {
                    kept.pop();
                }
                None if next.is_some() => skips_next_line = true,
                _ => {}
            }
        }
        if next.is_none() && !line.has_line_break() {
            removed_unterminated_last = true;
        }
    }
    let mut result: String = kept.iter().map(|line| line.text).collect();
    if removed_unterminated_last {
        let trimmed = result
            .strip_suffix('\n')
            .map(|rest| rest.strip_suffix('\r').unwrap_or(rest));
        if let Some(trimmed) = trimmed {
            result.truncate(trimmed.len());
        }
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const VECTORS_JSON: &str = include_str!("../../../../docs/contracts/page-marker-vectors.json");

    fn vectors() -> Value {
        serde_json::from_str(VECTORS_JSON).expect("page-marker-vectors.json is valid JSON")
    }

    fn cases<'a>(vectors: &'a Value, key: &str) -> &'a Vec<Value> {
        vectors[key].as_array().expect("vector list")
    }

    fn text<'a>(value: &'a Value, key: &str) -> &'a str {
        value[key]
            .as_str()
            .unwrap_or_else(|| panic!("{key} is a string"))
    }

    #[test]
    fn parse_matches_shared_vectors() {
        let vectors = vectors();
        for case in cases(&vectors, "parse") {
            assert_eq!(
                parse_page_marker_line(text(case, "line")),
                case["id"].as_str(),
                "{}",
                text(case, "name")
            );
        }
    }

    #[test]
    fn ids_match_shared_vectors() {
        let vectors = vectors();
        for case in cases(&vectors, "ids") {
            let expected: Vec<&str> = case["ids"]
                .as_array()
                .expect("ids")
                .iter()
                .filter_map(Value::as_str)
                .collect();
            assert_eq!(
                page_marker_ids(text(case, "content")),
                expected,
                "{}",
                text(case, "name")
            );
        }
    }

    /// A marker edit: `content`, `id` → the new content, `None` when unchanged.
    type MarkerEdit = fn(&str, &str) -> Option<String>;

    #[test]
    fn append_and_remove_match_shared_vectors() {
        let vectors = vectors();
        let edits: [(&str, MarkerEdit); 2] = [
            ("append", append_page_marker),
            ("remove", remove_page_markers),
        ];
        for (key, edit) in edits {
            for case in cases(&vectors, key) {
                assert_eq!(
                    edit(text(case, "content"), text(case, "id")).as_deref(),
                    case["expected"].as_str(),
                    "{key}: {}",
                    text(case, "name")
                );
            }
        }
    }

    #[test]
    fn append_then_remove_restores_the_content() {
        let id = "0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f";
        for original in ["", "Text", "Text\n\n", "# Title\n\nBody"] {
            let appended = append_page_marker(original, id).expect("appended");
            assert!(has_page_marker(&appended, id));
            let removed = remove_page_markers(&appended, id).expect("removed");
            assert_eq!(removed.trim_end(), original.trim_end());
        }
    }
}
