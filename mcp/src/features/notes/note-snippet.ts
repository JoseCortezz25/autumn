import { withoutColumnFences } from './column-fences';

const CONTEXT_BEFORE = 60;
const CONTEXT_AFTER = 100;
const ELLIPSIS = '…';

/**
 * Normalizes text for case- and diacritic-insensitive matching while preserving
 * 1:1 code-unit mapping for ASCII and combining-free lookups.
 */
export function foldForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Finds the start index and matched length of `needle` inside `haystack`
 * ignoring case and diacritics, mapping back to original `haystack` indices.
 */
function findFoldedIndex(
  haystack: string,
  needle: string
): { index: number; length: number } | null {
  const foldedNeedle = foldForSearch(needle);
  if (foldedNeedle === '') {
    return null;
  }
  const lowerIndex = haystack.toLowerCase().indexOf(needle.toLowerCase());
  if (lowerIndex >= 0) {
    return { index: lowerIndex, length: needle.length };
  }
  // Build index map from folded characters back to original UTF-16 offsets.
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < haystack.length; ) {
    const cp = haystack.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    const step = cp > 0xffff ? 2 : 1;
    const part = foldForSearch(ch);
    for (let j = 0; j < part.length; j += 1) {
      folded += part[j];
      map.push(i);
    }
    i += step;
  }
  const hit = folded.indexOf(foldedNeedle);
  if (hit < 0) {
    return null;
  }
  const start = map[hit] ?? 0;
  const endOffset = hit + foldedNeedle.length;
  const end = endOffset < map.length ? (map[endOffset] ?? haystack.length) : haystack.length;
  return { index: start, length: Math.max(1, end - start) };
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
 * Short excerpt of `content` around the first match of `query` (or its first
 * matching token when `tokens` are provided), or `null` when the content does
 * not contain it (the note matched by title or properties). The fence lines of
 * column layouts are left out (and never matched).
 */
export function buildSnippet(
  markdown: string,
  query: string,
  tokens?: readonly string[]
): string | null {
  if (query === '') {
    return null;
  }
  const content = withoutColumnFences(markdown);
  let hit = findFoldedIndex(content, query);
  if (hit === null && tokens !== undefined && tokens.length > 1) {
    for (const token of tokens) {
      hit = findFoldedIndex(content, token);
      if (hit !== null) {
        break;
      }
    }
  }
  if (hit === null) {
    return null;
  }
  const start = alignToCharacter(
    content,
    Math.max(0, hit.index - CONTEXT_BEFORE)
  );
  const end = alignToCharacter(
    content,
    Math.min(content.length, hit.index + hit.length + CONTEXT_AFTER)
  );
  const excerpt = content.slice(start, end).replace(/\s+/g, ' ').trim();
  const prefix = start > 0 ? ELLIPSIS : '';
  const suffix = end < content.length ? ELLIPSIS : '';
  return `${prefix}${excerpt}${suffix}`;
}
