/**
 * Wiki-link grammar (`[[Title]]`, `[[Title|alias]]`), normalization, rename
 * rewriting, and backlink snippets (without column fence lines). Mirrors `src-tauri/src/features/notes/links.rs`
 * exactly (docs/contracts/notes-contract.md §9); both are asserted against
 * `docs/contracts/wikilink-vectors.json`. Offsets are UTF-16 code units.
 */
import {
  MAX_LINK_TARGET_CHARS,
  MAX_LINKS_PER_NOTE,
  SNIPPET_CHARS_AFTER,
  SNIPPET_CHARS_BEFORE
} from '../../shared/contract';
import { withoutColumnFences } from './column-fences';
import {
  countCharacters,
  hasControlCharacters,
  trimWhiteSpace
} from '../../shared/text-rules';

export interface WikiLink {
  /** Offset of the first `[`. */
  from: number;
  /** Offset just after the closing `]]`. */
  to: number;
  /** Raw (untrimmed) target segment between `[[` and `|`/`]]`. */
  targetFrom: number;
  targetTo: number;
  /** Trimmed target as written. */
  target: string;
  /** Trimmed alias, `null` when absent or blank. */
  alias: string | null;
}

export interface Fence {
  marker: string;
  length: number;
}

const ELLIPSIS = '…';
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/** `normalize(text)`: trim (Unicode `White_Space`) then Unicode lowercase. */
export function normalizeLinkKey(text: string): string {
  return trimWhiteSpace(text).toLowerCase();
}

/** True when `title` can be the target of a link (no `[`, `]` or `|`). */
export function isLinkableTitle(title: string): boolean {
  return !/[[\]|]/.test(title);
}

function fenceMarker(
  line: string
): { marker: string; length: number; rest: string } | null {
  let indent = 0;
  while (line[indent] === ' ') {
    indent += 1;
  }
  if (indent > 3) {
    return null;
  }
  const marker = line[indent];
  if (marker !== '`' && marker !== '~') {
    return null;
  }
  let end = indent;
  while (line[end] === marker) {
    end += 1;
  }
  const length = end - indent;
  return length < 3 ? null : { marker, length, rest: line.slice(end) };
}

export function fenceOpen(line: string): Fence | null {
  const found = fenceMarker(line);
  if (found === null || (found.marker === '`' && found.rest.includes('`'))) {
    return null;
  }
  return { marker: found.marker, length: found.length };
}

export function closesFence(line: string, fence: Fence): boolean {
  const found = fenceMarker(line);
  return (
    found !== null &&
    found.marker === fence.marker &&
    found.length >= fence.length &&
    /^[ \t]*$/.test(found.rest)
  );
}

function backtickRun(line: string, start: number): number {
  let end = start;
  while (line[end] === '`') {
    end += 1;
  }
  return end - start;
}

/** Start of the next run of exactly `length` backticks at or after `from`. */
function closingBackticks(line: string, from: number, length: number): number {
  let index = from;
  while (index < line.length) {
    if (line[index] === '`') {
      const run = backtickRun(line, index);
      if (run === length) {
        return index;
      }
      index += run;
    } else {
      index += 1;
    }
  }
  return -1;
}

function parseLink(line: string, start: number, base: number): WikiLink | null {
  const close = line.indexOf(']]', start + 2);
  if (close < 0) {
    return null;
  }
  const inner = line.slice(start + 2, close);
  if (inner.includes('[') || inner.includes(']')) {
    return null;
  }
  const pipe = inner.indexOf('|');
  const targetRaw = pipe < 0 ? inner : inner.slice(0, pipe);
  const aliasRaw = pipe < 0 ? null : inner.slice(pipe + 1);
  const target = trimWhiteSpace(targetRaw);
  const length = countCharacters(target);
  if (
    length === 0 ||
    length > MAX_LINK_TARGET_CHARS ||
    hasControlCharacters(target)
  ) {
    return null;
  }
  const alias = aliasRaw === null ? '' : trimWhiteSpace(aliasRaw);
  return {
    from: base + start,
    to: base + close + 2,
    targetFrom: base + start + 2,
    targetTo: base + start + 2 + targetRaw.length,
    target,
    alias: alias === '' ? null : alias
  };
}

function scanLine(line: string, base: number, links: WikiLink[]): void {
  let index = 0;
  while (index < line.length) {
    const character = line[index];
    if (
      character === '\\' &&
      index + 1 < line.length &&
      ASCII_PUNCTUATION.test(line[index + 1] ?? '')
    ) {
      index += 2;
    } else if (character === '`') {
      const run = backtickRun(line, index);
      const close = closingBackticks(line, index + run, run);
      index = close < 0 ? index + run : close + run;
    } else if (character === '[' && line[index + 1] === '[') {
      const link = parseLink(line, index, base);
      if (link === null) {
        index += 1;
      } else {
        links.push(link);
        index = link.to - base;
      }
    } else {
      index += 1;
    }
  }
}

/** Every wiki-link in `text`, in document order (no cap). */
export function extractLinks(text: string): WikiLink[] {
  const links: WikiLink[] = [];
  let fence: Fence | null = null;
  let offset = 0;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      }
    } else {
      const opened = fenceOpen(line);
      if (opened !== null) {
        fence = opened;
      } else {
        scanLine(rawLine, offset, links);
      }
    }
    offset += rawLine.length + 1;
  }
  return links;
}

/** The links that get indexed: the first `MAX_LINKS_PER_NOTE`. */
export function indexedLinks(text: string): WikiLink[] {
  return extractLinks(text).slice(0, MAX_LINKS_PER_NOTE);
}

/**
 * Replaces the target of every link whose key equals `normalize(oldTitle)`
 * with `newTitle`, keeping `[[`, any `|alias` part and `]]` verbatim.
 */
export function rewriteLinks(
  text: string,
  oldTitle: string,
  newTitle: string
): string {
  const oldKey = normalizeLinkKey(oldTitle);
  let result = '';
  let cursor = 0;
  for (const link of extractLinks(text)) {
    if (normalizeLinkKey(link.target) !== oldKey) {
      continue;
    }
    result += text.slice(cursor, link.targetFrom) + newTitle;
    cursor = link.targetTo;
  }
  return result + text.slice(cursor);
}

/**
 * Excerpt of `text` around `from..to` (a link), counted in characters,
 * without the fence lines of column layouts.
 */
export function snippetAround(
  content: string,
  from: number,
  to: number
): string {
  const text = withoutColumnFences(content);
  const before = Array.from(text.slice(0, from));
  const after = Array.from(text.slice(to));
  const head = before.slice(Math.max(0, before.length - SNIPPET_CHARS_BEFORE));
  const tail = after.slice(0, SNIPPET_CHARS_AFTER);
  const excerpt = (head.join('') + text.slice(from, to) + tail.join(''))
    .split(/\s+/u)
    .filter(part => part !== '')
    .join(' ');
  const prefix = head.length < before.length ? ELLIPSIS : '';
  const suffix = tail.length < after.length ? ELLIPSIS : '';
  return `${prefix}${excerpt}${suffix}`;
}
