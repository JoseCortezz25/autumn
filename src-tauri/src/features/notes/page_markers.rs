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

fn is_lowercase_uuid(text: &str) -> bool {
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
/// none. A blank line left between two blank lines (or at the end) by the
/// removal goes too, so the blocks around keep a single blank line.
pub fn remove_page_markers(content: &str, note_id: &str) -> Option<String> {
    let (lines, _) = scan(content);
    if !lines.iter().any(|line| line.marker == Some(note_id)) {
        return None;
    }
    let mut kept: Vec<&ScannedLine<'_>> = Vec::with_capacity(lines.len());
    let mut removed_unterminated_last = false;
    for (index, line) in lines.iter().enumerate() {
        if line.marker != Some(note_id) {
            kept.push(line);
            continue;
        }
        let next = lines.get(index + 1);
        let is_followed_by_blank = next.is_none_or(|next| next.is_blank());
        if is_followed_by_blank && kept.last().is_some_and(|previous| previous.is_blank()) {
            kept.pop();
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

    const A: &str = "0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f";
    const B: &str = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

    fn marker(id: &str) -> String {
        page_marker(id)
    }

    #[test]
    fn parses_lenient_spacing_but_not_indentation_or_other_ids() {
        assert_eq!(parse_page_marker_line(&marker(A)), Some(A));
        assert_eq!(
            parse_page_marker_line(&format!("<!--page:{A}-->  \r")),
            Some(A)
        );
        assert_eq!(
            parse_page_marker_line(&format!("<!--\tpage:  {A}\t-->")),
            Some(A)
        );
        assert_eq!(parse_page_marker_line(&format!(" {}", marker(A))), None);
        assert_eq!(
            parse_page_marker_line(&format!("<!-- page: {} -->", A.to_uppercase())),
            None
        );
        assert_eq!(parse_page_marker_line("<!-- page: not-a-uuid -->"), None);
        assert_eq!(
            parse_page_marker_line(&format!("<!-- page: {A} --> text")),
            None
        );
    }

    #[test]
    fn markers_in_fenced_code_do_not_count() {
        let content = format!("```\n{}\n```\n{}", marker(A), marker(B));
        assert_eq!(page_marker_ids(&content), vec![B]);
        assert!(!has_page_marker(&content, A));
    }

    #[test]
    fn append_separates_with_one_blank_line() {
        let m = marker(A);
        assert_eq!(append_page_marker("", A), Some(m.clone()));
        assert_eq!(append_page_marker("Text", A), Some(format!("Text\n\n{m}")));
        assert_eq!(
            append_page_marker("Text\n", A),
            Some(format!("Text\n\n{m}"))
        );
        assert_eq!(
            append_page_marker("Text\n\n", A),
            Some(format!("Text\n\n{m}"))
        );
        assert_eq!(
            append_page_marker("Text\r\n", A),
            Some(format!("Text\r\n\r\n{m}"))
        );
    }

    #[test]
    fn append_skips_an_existing_marker_and_an_open_fence() {
        let content = format!("Intro\n{}\nOutro", marker(A));
        assert_eq!(append_page_marker(&content, A), None);
        assert_eq!(append_page_marker("```\ncode", A), None);
    }

    #[test]
    fn remove_drops_every_marker_line_and_the_extra_blank_line() {
        let m = marker(A);
        assert_eq!(
            remove_page_markers(&format!("Text\n\n{m}"), A),
            Some("Text".into())
        );
        assert_eq!(
            remove_page_markers(&format!("A\n\n{m}\n\nB"), A),
            Some("A\n\nB".into())
        );
        assert_eq!(
            remove_page_markers(&format!("A\n{m}\nB\n{m}\n"), A),
            Some("A\nB\n".into())
        );
        assert_eq!(remove_page_markers(&m, A), Some(String::new()));
        assert_eq!(remove_page_markers("Nothing here", A), None);
    }

    #[test]
    fn remove_keeps_other_markers_and_code() {
        let content = format!("{}\n```\n{}\n```\n{}", marker(A), marker(A), marker(B));
        assert_eq!(
            remove_page_markers(&content, A),
            Some(format!("```\n{}\n```\n{}", marker(A), marker(B)))
        );
    }

    #[test]
    fn append_then_remove_restores_the_content() {
        for original in ["", "Text", "Text\n\n", "# Title\n\nBody"] {
            let appended = append_page_marker(original, A).expect("appended");
            let removed = remove_page_markers(&appended, A).expect("removed");
            assert_eq!(removed.trim_end(), original.trim_end());
        }
    }
}
