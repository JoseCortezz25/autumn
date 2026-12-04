//! Meeting markers (contract §14): a line `<!-- meeting: <meeting-id> -->` in a
//! note's Markdown shows one meeting as a block. Pure functions; the same
//! grammar is implemented by the MCP server
//! (`mcp/src/features/notes/meeting-markers.ts`) and the editor
//! (`src/features/meetings/model/meeting-marker.ts`).
//!
//! A marker line is, after an optional trailing `\r`: `<!--`, optional
//! spaces/tabs, `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID,
//! optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
//! indentation. Lines inside fenced code blocks are never markers.

#[cfg(test)]
use crate::features::notes::links::{Fence, closes_fence, fence_open};
#[cfg(test)]
use crate::features::notes::page_markers::is_lowercase_uuid;

/// The marker line writers produce for `meeting_id`.
pub fn meeting_marker(meeting_id: &str) -> String {
    format!("<!-- meeting: {meeting_id} -->")
}

/// The meeting id a line names when it is a meeting marker (`line` has no `\n`).
/// The Rust core never reads markers (the meeting row is the source of
/// truth); the parser exists so the shared vectors pin the grammar here too.
#[cfg(test)]
pub fn parse_meeting_marker_line(line: &str) -> Option<&str> {
    let line = line.strip_suffix('\r').unwrap_or(line);
    let rest = line
        .trim_end_matches([' ', '\t'])
        .strip_prefix("<!--")?
        .trim_start_matches([' ', '\t'])
        .strip_prefix("meeting:")?
        .strip_suffix("-->")?
        .trim_matches([' ', '\t']);
    is_lowercase_uuid(rest).then_some(rest)
}

/// Ids named by the meeting markers of `content` (outside fenced code), in
/// document order, repeats included.
#[cfg(test)]
pub fn meeting_marker_ids(content: &str) -> Vec<&str> {
    let mut ids = Vec::new();
    let mut fence: Option<Fence> = None;
    for text in content.split('\n') {
        let line = text.strip_suffix('\r').unwrap_or(text);
        match fence {
            Some(open) => {
                if closes_fence(line, open) {
                    fence = None;
                }
            }
            None => {
                fence = fence_open(line);
                if fence.is_none()
                    && let Some(id) = parse_meeting_marker_line(line)
                {
                    ids.push(id);
                }
            }
        }
    }
    ids
}

/// `content` with a marker for `meeting_id` as its first line, followed by a
/// blank line and the content unchanged (an empty note becomes the marker
/// alone). A note written with `\r\n` gets `\r\n`.
pub fn prepend_meeting_marker(content: &str, meeting_id: &str) -> String {
    let marker = meeting_marker(meeting_id);
    if content.is_empty() {
        return marker;
    }
    let ending = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    format!("{marker}{ending}{ending}{content}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const VECTORS_JSON: &str =
        include_str!("../../../../docs/contracts/meeting-marker-vectors.json");

    fn vectors() -> Value {
        serde_json::from_str(VECTORS_JSON).expect("meeting-marker-vectors.json is valid JSON")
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
                parse_meeting_marker_line(text(case, "line")),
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
                meeting_marker_ids(text(case, "content")),
                expected,
                "{}",
                text(case, "name")
            );
        }
    }

    #[test]
    fn prepend_matches_shared_vectors() {
        let vectors = vectors();
        for case in cases(&vectors, "prepend") {
            assert_eq!(
                prepend_meeting_marker(text(case, "content"), text(case, "id")),
                text(case, "expected"),
                "{}",
                text(case, "name")
            );
        }
    }

    #[test]
    fn the_built_marker_parses_back() {
        let id = "0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f";
        assert_eq!(parse_meeting_marker_line(&meeting_marker(id)), Some(id));
    }
}
