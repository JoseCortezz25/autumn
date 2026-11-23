/**
 * Pure text matching for find-in-note. Matching is literal (never a regular
 * expression), case-insensitive and accent-insensitive: the document and the
 * query are both folded (decomposed, lower-cased, combining marks dropped), so
 * "nacio" finds "nació" and "NACIÓN".
 *
 * Folding can change the text's length: "é" typed as `e` + U+0301 folds to one
 * code unit, "İ" to "i", a Hangul syllable to its jamo. Every folded code unit
 * therefore keeps the source range of the character it came from, and each
 * match maps back to exact document offsets that never split a character.
 */

export interface MatchRange {
  readonly from: number;
  readonly to: number;
}

/** Folded text plus, per folded code unit, the source character it came from. */
export interface FoldedText {
  readonly text: string;
  /** Source offset where the character behind each folded unit starts. */
  readonly starts: Int32Array;
  /** Source offset where that character ends (trailing combining marks included). */
  readonly ends: Int32Array;
}

const COMBINING_MARKS = /\p{M}/gu;
/** Distinct non-ASCII code points a note uses are few; the cache stays small. */
const MAX_CACHED_FOLDS = 4096;
const foldCache = new Map<number, string>();
/** Code units decoded per `String.fromCharCode` call (stays under arg limits). */
const DECODE_CHUNK = 8192;

/** Folds one non-ASCII code point; an empty result means "ignore it". */
function foldCodePoint(codePoint: number): string {
  const cached = foldCache.get(codePoint);
  if (cached !== undefined) {
    return cached;
  }
  const folded = String.fromCodePoint(codePoint)
    .normalize('NFD')
    .toLowerCase()
    .replace(COMBINING_MARKS, '');
  if (foldCache.size >= MAX_CACHED_FOLDS) {
    foldCache.clear();
  }
  foldCache.set(codePoint, folded);
  return folded;
}

function decodeUnits(units: Uint16Array, length: number): string {
  let text = '';
  for (let start = 0; start < length; start += DECODE_CHUNK) {
    text += String.fromCharCode(
      ...units.subarray(start, Math.min(length, start + DECODE_CHUNK))
    );
  }
  return text;
}

/**
 * Folds `source` for searching and records where each folded code unit came
 * from. Combining marks (and anything else that folds to nothing) join the
 * character before them, so a match ending on "o" of "o" + U+0301 includes
 * the accent.
 */
export function foldText(source: string): FoldedText {
  let units = new Uint16Array(source.length + 16);
  let starts = new Int32Array(units.length);
  let ends = new Int32Array(units.length);
  let length = 0;
  /** Folded index of the first unit of the last kept character (-1: none). */
  let previousStart = -1;

  function reserve(extra: number) {
    if (length + extra <= units.length) {
      return;
    }
    const capacity = Math.max(units.length * 2, length + extra);
    const nextUnits = new Uint16Array(capacity);
    const nextStarts = new Int32Array(capacity);
    const nextEnds = new Int32Array(capacity);
    nextUnits.set(units.subarray(0, length));
    nextStarts.set(starts.subarray(0, length));
    nextEnds.set(ends.subarray(0, length));
    units = nextUnits;
    starts = nextStarts;
    ends = nextEnds;
  }

  let offset = 0;
  while (offset < source.length) {
    const code = source.charCodeAt(offset);
    if (code < 0x80) {
      // ASCII fast path: only A–Z change.
      reserve(1);
      units[length] = code >= 65 && code <= 90 ? code + 32 : code;
      starts[length] = offset;
      ends[length] = offset + 1;
      previousStart = length;
      length += 1;
      offset += 1;
      continue;
    }
    const codePoint = source.codePointAt(offset) ?? code;
    const end = offset + (codePoint > 0xffff ? 2 : 1);
    const folded = foldCodePoint(codePoint);
    if (folded.length === 0) {
      for (let index = Math.max(previousStart, 0); index < length; index += 1) {
        ends[index] = end;
      }
    } else {
      reserve(folded.length);
      for (let index = 0; index < folded.length; index += 1) {
        units[length + index] = folded.charCodeAt(index);
        starts[length + index] = offset;
        ends[length + index] = end;
      }
      previousStart = length;
      length += folded.length;
    }
    offset = end;
  }

  return {
    text: decodeUnits(units, length),
    starts: starts.slice(0, length),
    ends: ends.slice(0, length)
  };
}

/** The query folded the same way as the document. */
export function foldQuery(query: string): string {
  return foldText(query).text;
}

/**
 * Every match of `query` in `folded`, as document ranges in document order.
 * Matches never overlap: the search resumes after each hit, so "aa" finds two
 * matches in "aaaa"; adjacent matches are all kept. An empty query (or one
 * made only of combining marks) matches nothing.
 */
export function findMatches(folded: FoldedText, query: string): MatchRange[] {
  const needle = foldQuery(query);
  if (needle.length === 0) {
    return [];
  }
  const matches: MatchRange[] = [];
  let lastTo = -1;
  let index = folded.text.indexOf(needle);
  while (index >= 0) {
    const from = folded.starts[index];
    const to = folded.ends[index + needle.length - 1];
    // Two hits inside one source character (part of a syllable) map to the
    // same range: keep the first.
    if (from >= lastTo) {
      matches.push({ from, to });
      lastTo = to;
    }
    index = folded.text.indexOf(needle, index + needle.length);
  }
  return matches;
}

/** `findMatches` over plain text (folds it first). */
export function findMatchesInText(source: string, query: string): MatchRange[] {
  return findMatches(foldText(source), query);
}
