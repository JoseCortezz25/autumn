/**
 * Embedded database fence helpers (` ```autumn-database\n<uuid>\n``` `).
 * Mirrors `src/features/databases/model/database-block.ts` and
 * `mcp/src/features/notes/page-markers.ts`.
 */
import { closesFence, fenceOpen } from '../notes/note-links';
import type { Fence } from '../notes/note-links';

export const DATABASE_BLOCK_INFO = 'autumn-database';

const UUID_LINE =
  /^[ \t]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[ \t]*$/i;

const OPENING_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** The fenced Markdown block that embeds `databaseId` (no trailing newline). */
export function databaseFence(databaseId: string): string {
  return `\`\`\`${DATABASE_BLOCK_INFO}\n${databaseId}\n\`\`\``;
}

interface ScannedLine {
  text: string;
  body: string;
}

function splitLines(content: string): ScannedLine[] {
  const lines: ScannedLine[] = [];
  let start = 0;
  while (start < content.length) {
    const end = content.indexOf('\n', start);
    const next = end === -1 ? content.length : end + 1;
    const text = content.slice(start, next);
    let body = text.endsWith('\n') ? text.slice(0, -1) : text;
    body = body.endsWith('\r') ? body.slice(0, -1) : body;
    lines.push({ text, body });
    start = next;
  }
  return lines;
}

function isBlank(line: ScannedLine): boolean {
  return /^[ \t]*$/.test(line.body);
}

interface DatabaseFenceSpan {
  databaseId: string;
  startLine: number;
  endLine: number;
}

function scanDatabaseFences(content: string): {
  lines: ScannedLine[];
  spans: DatabaseFenceSpan[];
  endsInFence: boolean;
} {
  const lines = splitLines(content);
  const spans: DatabaseFenceSpan[] = [];
  let index = 0;
  let endsInFence = false;
  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined) {
      break;
    }
    const fence: Fence | null = fenceOpen(line.body);
    if (fence === null) {
      index += 1;
      continue;
    }
    const opening = OPENING_FENCE.exec(line.body);
    const isDatabaseInfo =
      opening !== null && (opening[2]?.trim() ?? '') === DATABASE_BLOCK_INFO;
    let end = index + 1;
    let closed = false;
    while (end < lines.length) {
      const candidate = lines[end];
      if (candidate !== undefined && closesFence(candidate.body, fence)) {
        closed = true;
        break;
      }
      end += 1;
    }
    if (!closed) {
      endsInFence = true;
      break;
    }
    if (isDatabaseInfo && end === index + 2) {
      const idLine = lines[index + 1];
      const match = idLine !== undefined ? UUID_LINE.exec(idLine.body) : null;
      if (match?.[1] !== undefined) {
        spans.push({
          databaseId: match[1].toLowerCase(),
          startLine: index,
          endLine: end
        });
      }
    }
    index = end + 1;
  }
  return { lines, spans, endsInFence };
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
 * `content` with an `autumn-database` fence for `databaseId` appended after a
 * blank line, or `null` when it already has one or ends inside an unclosed fence.
 */
export function appendDatabaseFence(
  content: string,
  databaseId: string
): string | null {
  const normalizedId = databaseId.toLowerCase();
  const { spans, endsInFence } = scanDatabaseFences(content);
  if (endsInFence || spans.some(span => span.databaseId === normalizedId)) {
    return null;
  }
  const ending = content.includes('\r\n') ? '\r\n' : '\n';
  let separator = '';
  if (content !== '') {
    const breaks = trailingLineBreaks(content);
    separator = breaks === 0 ? ending + ending : breaks === 1 ? ending : '';
  }
  const fence = databaseFence(normalizedId).replaceAll('\n', ending);
  return `${content}${separator}${fence}`;
}

/**
 * `content` without its `autumn-database` fence blocks for `databaseId`, or
 * `null` when it has none. Cleans up one adjacent blank line when present.
 */
export function removeDatabaseFences(
  content: string,
  databaseId: string
): string | null {
  const normalizedId = databaseId.toLowerCase();
  const { lines, spans } = scanDatabaseFences(content);
  const matching = spans.filter(span => span.databaseId === normalizedId);
  if (matching.length === 0) {
    return null;
  }
  const spanByStart = new Map<number, DatabaseFenceSpan>(
    matching.map(span => [span.startLine, span])
  );
  const kept: ScannedLine[] = [];
  let removedUnterminatedLast = false;
  let index = 0;
  while (index < lines.length) {
    const span = spanByStart.get(index);
    if (span === undefined) {
      const line = lines[index];
      if (line !== undefined) {
        kept.push(line);
      }
      index += 1;
      continue;
    }
    const lastLine = lines[span.endLine];
    const next = lines[span.endLine + 1];
    if (next === undefined || isBlank(next)) {
      const previous = kept.at(-1);
      if (previous !== undefined && isBlank(previous)) {
        kept.pop();
      } else if (previous === undefined && next !== undefined) {
        index = span.endLine + 2;
        continue;
      }
    }
    if (next === undefined && lastLine !== undefined && !lastLine.text.endsWith('\n')) {
      removedUnterminatedLast = true;
    }
    index = span.endLine + 1;
  }
  let result = kept.map(line => line.text).join('');
  if (removedUnterminatedLast && result.endsWith('\n')) {
    result = result.slice(0, -1);
    if (result.endsWith('\r')) {
      result = result.slice(0, -1);
    }
  }
  return result;
}
