/**
 * Page markers (contract §13): a line `<!-- page: <note-id> -->` in a note
 * shows one of its child pages as a block. Same grammar as the Rust core
 * (`src-tauri/src/features/notes/page_markers.rs`) and the MCP server
 * (`mcp/src/features/notes/page-markers.ts`); all three are asserted against
 * `docs/contracts/page-marker-vectors.json`.
 *
 * A marker line is, after an optional trailing `\r`: `<!--`, optional
 * spaces/tabs, `page:`, optional spaces/tabs, a lowercase hyphenated UUID,
 * optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
 * indentation. The block editor sees fenced code as code, so a marker line
 * inside a fence is never a page block there either.
 */

const MARKER_LINE =
  /^<!--[ \t]*page:[ \t]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*-->[ \t]*$/;

/** The marker line written for `noteId`. */
export function pageMarker(noteId: string): string {
  return `<!-- page: ${noteId} -->`;
}

/** The note id a line names when it is a page marker (`line` has no `\n`). */
export function parsePageMarkerLine(line: string): string | null {
  const body = line.endsWith('\r') ? line.slice(0, -1) : line;
  return MARKER_LINE.exec(body)?.[1] ?? null;
}
