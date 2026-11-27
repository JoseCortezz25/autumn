import { withoutColumnFences } from './column-fences';

const CONTEXT_BEFORE = 60;
const CONTEXT_AFTER = 100;
const ELLIPSIS = '…';

/** SQLite `LIKE` is case-insensitive for ASCII letters only; mirror that. */
function foldAsciiCase(value: string): string {
  return value.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** Moves `index` off the second half of a surrogate pair. */
function alignToCharacter(value: string, index: number): number {
  return index > 0 &&
    index < value.length &&
    isLowSurrogate(value.charCodeAt(index))
    ? index - 1
    : index;
}

/**
 * Short excerpt of `content` around the first match of `query`, or `null`
 * when the content does not contain it (the note matched by title). The
 * fence lines of column layouts are left out (and never matched).
 */
export function buildSnippet(markdown: string, query: string): string | null {
  if (query === '') {
    return null;
  }
  const content = withoutColumnFences(markdown);
  const matchIndex = foldAsciiCase(content).indexOf(foldAsciiCase(query));
  if (matchIndex < 0) {
    return null;
  }
  const start = alignToCharacter(
    content,
    Math.max(0, matchIndex - CONTEXT_BEFORE)
  );
  const end = alignToCharacter(
    content,
    Math.min(content.length, matchIndex + query.length + CONTEXT_AFTER)
  );
  const excerpt = content.slice(start, end).replace(/\s+/g, ' ').trim();
  const prefix = start > 0 ? ELLIPSIS : '';
  const suffix = end < content.length ? ELLIPSIS : '';
  return `${prefix}${excerpt}${suffix}`;
}
