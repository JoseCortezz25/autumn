/**
 * Meeting markers (contract §14): a line `<!-- meeting: <meeting-id> -->` in a
 * note's Markdown shows one meeting as a block. This server never writes or
 * removes them (it has no meeting write tool); tools keep them as opaque lines.
 * Mirrors `src-tauri/src/features/meetings/markers.rs`.
 *
 * A marker line is, after an optional trailing `\r`: `<!--`, optional
 * spaces/tabs, `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID,
 * optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
 * indentation. Lines inside fenced code blocks are never markers.
 */
import { closesFence, fenceOpen } from './note-links';
import type { Fence } from './note-links';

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

/** Ids named by the meeting markers of `content`, in order, repeats included. */
export function meetingMarkerIds(content: string): string[] {
  const ids: string[] = [];
  let fence: Fence | null = null;
  for (const text of content.split('\n')) {
    const line = text.endsWith('\r') ? text.slice(0, -1) : text;
    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    fence = fenceOpen(line);
    if (fence === null) {
      const id = parseMeetingMarkerLine(line);
      if (id !== null) {
        ids.push(id);
      }
    }
  }
  return ids;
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
