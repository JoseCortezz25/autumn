/**
 * Page markers (contract §13): a line `<!-- page: <note-id> -->` in a parent
 * note's Markdown shows one of its child pages as a block. Mirrors
 * `src-tauri/src/features/notes/page_markers.rs` exactly.
 *
 * A marker line is, after an optional trailing `\r`: `<!--`, optional
 * spaces/tabs, `page:`, optional spaces/tabs, a lowercase hyphenated UUID,
 * optional spaces/tabs, `-->`, optional trailing spaces/tabs. No leading
 * indentation. Lines inside fenced code blocks are never markers.
 */
import { closesFence, fenceOpen } from './note-links';
import type { Fence } from './note-links';

const MARKER_LINE =
  /^<!--[ \t]*page:[ \t]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*-->[ \t]*$/;

/** The marker line writers produce for `noteId`. */
export function pageMarker(noteId: string): string {
  return `<!-- page: ${noteId} -->`;
}

/** The note id a line names when it is a page marker (`line` has no `\n`). */
export function parsePageMarkerLine(line: string): string | null {
  const body = line.endsWith('\r') ? line.slice(0, -1) : line;
  return MARKER_LINE.exec(body)?.[1] ?? null;
}

interface ScannedLine {
  /** The line with its line break (if any). */
  text: string;
  /** The id of the page marker on this line (outside fenced code). */
  marker: string | null;
}

function isBlank(line: ScannedLine): boolean {
  return /^[ \t\r\n]*$/.test(line.text);
}

function splitLines(content: string): string[] {
  const lines: string[] = [];
  let start = 0;
  while (start < content.length) {
    const end = content.indexOf('\n', start);
    const next = end === -1 ? content.length : end + 1;
    lines.push(content.slice(start, next));
    start = next;
  }
  return lines;
}

/** The lines of `content`, and whether it ends inside an unclosed fence. */
function scan(content: string): { lines: ScannedLine[]; endsInFence: boolean } {
  const lines: ScannedLine[] = [];
  let fence: Fence | null = null;
  for (const text of splitLines(content)) {
    let body = text.endsWith('\n') ? text.slice(0, -1) : text;
    body = body.endsWith('\r') ? body.slice(0, -1) : body;
    let marker: string | null = null;
    if (fence !== null) {
      if (closesFence(body, fence)) {
        fence = null;
      }
    } else {
      fence = fenceOpen(body);
      marker = fence === null ? parsePageMarkerLine(body) : null;
    }
    lines.push({ text, marker });
  }
  return { lines, endsInFence: fence !== null };
}

/** Ids named by the page markers of `content`, in document order. */
export function pageMarkerIds(content: string): string[] {
  return scan(content)
    .lines.map(line => line.marker)
    .filter((marker): marker is string => marker !== null);
}

function trailingLineBreaks(content: string): number {
  let count = 0;
  let rest = content;
  while (rest.endsWith('\n')) {
    count += 1;
    rest = rest.slice(0, -1);
    if (rest.endsWith('\r')) {
      rest = rest.slice(0, -1);
    }
  }
  return count;
}

/**
 * `content` with a marker for `noteId` appended after a blank line, or `null`
 * when it already has one or ends inside an unclosed code fence.
 */
export function appendPageMarker(
  content: string,
  noteId: string
): string | null {
  const { lines, endsInFence } = scan(content);
  if (endsInFence || lines.some(line => line.marker === noteId)) {
    return null;
  }
  const ending = content.includes('\r\n') ? '\r\n' : '\n';
  let separator = '';
  if (content !== '') {
    const breaks = trailingLineBreaks(content);
    separator = breaks === 0 ? ending + ending : breaks === 1 ? ending : '';
  }
  return `${content}${separator}${pageMarker(noteId)}`;
}

/**
 * `content` without its marker lines for `noteId`, or `null` when it has
 * none. When a removed line has a blank line (or the end of the note) after
 * it, one blank line around it goes too (the one before it, or the one after
 * it when it was the first line). A removed last line without a line break
 * takes the line break before it.
 */
export function removePageMarkers(
  content: string,
  noteId: string
): string | null {
  const { lines } = scan(content);
  if (!lines.some(line => line.marker === noteId)) {
    return null;
  }
  const kept: ScannedLine[] = [];
  let removedUnterminatedLast = false;
  let skipsNextLine = false;
  lines.forEach((line, index) => {
    if (skipsNextLine) {
      // A blank line (never a marker) right after a removed first line.
      skipsNextLine = false;
      return;
    }
    if (line.marker !== noteId) {
      kept.push(line);
      return;
    }
    const next = lines[index + 1];
    if (next === undefined || isBlank(next)) {
      const previous = kept.at(-1);
      if (previous !== undefined && isBlank(previous)) {
        kept.pop();
      } else if (previous === undefined && next !== undefined) {
        skipsNextLine = true;
      }
    }
    if (next === undefined && !line.text.endsWith('\n')) {
      removedUnterminatedLast = true;
    }
  });
  let result = kept.map(line => line.text).join('');
  if (removedUnterminatedLast && result.endsWith('\n')) {
    result = result.slice(0, -1);
    if (result.endsWith('\r')) {
      result = result.slice(0, -1);
    }
  }
  return result;
}
