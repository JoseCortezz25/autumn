//! Meeting markers (contract §14): a line `<!-- meeting: <meeting-id> -->` in a
//! note's Markdown shows one meeting as a block. Pure functions; the same
//! grammar is implemented by the MCP server
//! (`mcp/src/features/notes/meeting-markers.ts`) and the editor
//! (`src/features/meetings/model/meeting-marker.ts`).
//!
//! A marker line is, after an optional trailing `\r`: `<!--`, optional
//! spaces/tabs, `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID,
//! optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
//! indentation. Which lines of a note are markers (not in fenced code, an
//! HTML block, a quote or a list item) is decided by the editors' CommonMark
//! parser. The Rust core only reads the marker lines at the very top of a
//! note (the v15 migration), where every marker line is a block of its own.

use crate::features::notes::page_markers::is_lowercase_uuid;

/// The marker line writers produce for `meeting_id`.
pub fn meeting_marker(meeting_id: &str) -> String {
    format!("<!-- meeting: {meeting_id} -->")
}

/// The meeting id a line names when it is a meeting marker (`line` has no `\n`).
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

/// Ids of the marker lines at the top of `content`: the lines before the first
/// one that is neither a marker nor blank. A note's first lines are top-level
/// blocks, so these are markers for every reader (contract §14.1).
pub fn leading_meeting_marker_ids(content: &str) -> Vec<&str> {
    let mut ids = Vec::new();
    for text in content.split('\n') {
        let line = text.strip_suffix('\r').unwrap_or(text);
        if line.trim_matches([' ', '\t']).is_empty() {
            continue;
        }
        match parse_meeting_marker_line(line) {
            Some(id) => ids.push(id),
            None => break,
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
    fn leading_markers_stop_at_the_first_other_line() {
        let a = "0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f";
        let b = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
        let content = format!(
            "\r\n<!-- meeting: {a} -->\r\n\r\n<!--meeting:{b}-->\nText\n<!-- meeting: {a} -->"
        );
        assert_eq!(leading_meeting_marker_ids(&content), vec![a, b]);
        assert!(leading_meeting_marker_ids(&format!("  <!-- meeting: {a} -->")).is_empty());
        assert!(leading_meeting_marker_ids(&format!("```\n<!-- meeting: {a} -->")).is_empty());
        assert!(leading_meeting_marker_ids("").is_empty());
    }

    #[test]
    fn the_built_marker_parses_back() {
        let id = "0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f";
        assert_eq!(parse_meeting_marker_line(&meeting_marker(id)), Some(id));
    }
}
