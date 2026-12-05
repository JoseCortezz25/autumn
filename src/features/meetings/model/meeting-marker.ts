/**
 * Meeting markers (contract §14): a line `<!-- meeting: <meeting-id> -->` in a
 * note shows one meeting as a block. Same line grammar as the Rust core
 * (`src-tauri/src/features/meetings/markers.rs`) and the MCP server
 * (`mcp/src/features/notes/meeting-markers.ts`); all three are asserted
 * against `docs/contracts/meeting-marker-vectors.json`.
 *
 * A marker line is, after an optional trailing `\r`: `<!--`, optional
 * spaces/tabs, `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID,
 * optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
 * indentation. A marker is also a block of its own at the top level of the
 * note or of a column body: the editors and the PDF export read it with the
 * CommonMark parser, so a line in fenced code, an HTML block, a quote or a
 * list item is never a meeting block.
 *
 * The meeting row is the source of truth: removing a marker never deletes
 * its meeting, and a marker whose meeting is gone shows a "missing" block.
 */

const MARKER_LINE =
  /^<!--[ \t]*meeting:[ \t]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*-->[ \t]*$/;

/** The marker line written for `meetingId`. */
export function meetingMarker(meetingId: string): string {
  return `<!-- meeting: ${meetingId} -->`;
}

/** The meeting id a line names when it is a meeting marker (`line` has no `\n`). */
export function parseMeetingMarkerLine(line: string): string | null {
  const body = line.endsWith('\r') ? line.slice(0, -1) : line;
  return MARKER_LINE.exec(body)?.[1] ?? null;
}
