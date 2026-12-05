/**
 * Meeting markers (contract §14): a line `<!-- meeting: <meeting-id> -->` in a
 * note's Markdown shows one meeting as a block. This server never writes or
 * removes them (it has no meeting write tool); tools keep them as opaque lines.
 * Mirrors `src-tauri/src/features/meetings/markers.rs`.
 *
 * A marker line is, after an optional trailing `\r`: `<!--`, optional
 * spaces/tabs, `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID,
 * optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
 * indentation. Which lines of a note are markers (not in fenced code, an HTML
 * block, a quote or a list item) is decided by the editors' CommonMark
 * parser; this server never reads markers, so it has no note scanner.
 */

const MARKER_LINE =
  /^<!--[ \t]*meeting:[ \t]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*-->[ \t]*$/;

/** The marker line writers produce for `meetingId`. */
export function meetingMarker(meetingId: string): string {
  return `<!-- meeting: ${meetingId} -->`;
}

/** The meeting id a line names when it is a meeting marker (`line` has no `\n`). */
export function parseMeetingMarkerLine(line: string): string | null {
  const body = line.endsWith('\r') ? line.slice(0, -1) : line;
  return MARKER_LINE.exec(body)?.[1] ?? null;
}

/**
 * `content` with a marker for `meetingId` as its first line, then a blank line
 * and the content unchanged (an empty note becomes the marker alone).
 */
export function prependMeetingMarker(
  content: string,
  meetingId: string
): string {
  const marker = meetingMarker(meetingId);
  if (content.length === 0) {
    return marker;
  }
  const ending = content.includes('\r\n') ? '\r\n' : '\n';
  return `${marker}${ending}${ending}${content}`;
}
