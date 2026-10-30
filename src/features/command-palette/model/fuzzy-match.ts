/**
 * Small fuzzy matcher for the command palette: case- and accent-insensitive,
 * ranked so that a prefix beats a word start, which beats a substring, which
 * beats a scattered subsequence. `null` means "no match".
 */

const MATCH_TIERS = {
  exact: 5000,
  prefix: 4000,
  wordStart: 3000,
  substring: 2000,
  subsequence: 1000
} as const;

/** Lower-cases and strips diacritics (`Canción` → `cancion`). */
export function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) {
    return true;
  }
  return !/[\p{L}\p{N}]/u.test(text[index - 1]);
}

function wordStartIndex(text: string, query: string): number {
  let index = text.indexOf(query);
  while (index !== -1) {
    if (isWordStart(text, index)) {
      return index;
    }
    index = text.indexOf(query, index + 1);
  }
  return -1;
}

/**
 * Score of a subsequence match (every query character in order). The first
 * character must start a word (`rdmp` → "Roadmap", but `re` never matches
 * "Graph view"); fewer gaps and more word starts rank higher.
 */
function subsequenceScore(text: string, query: string): number | null {
  const first = query[0];
  let start = text.indexOf(first);
  while (start !== -1 && !isWordStart(text, start)) {
    start = text.indexOf(first, start + 1);
  }
  if (start === -1) {
    return null;
  }
  let textIndex = start;
  let gaps = 0;
  let wordStarts = 0;
  let previous = -1;
  for (const char of query) {
    const found = text.indexOf(char, textIndex);
    if (found === -1) {
      return null;
    }
    if (previous !== -1 && found !== previous + 1) {
      gaps += found - previous - 1;
    }
    if (isWordStart(text, found)) {
      wordStarts += 1;
    }
    previous = found;
    textIndex = found + 1;
  }
  return Math.max(
    1,
    MATCH_TIERS.subsequence - Math.min(gaps, 400) * 2 + wordStarts * 20
  );
}

export const MATCH_MODES = {
  /** Prefix, word start, substring or subsequence. */
  fuzzy: 'fuzzy',
  /** Prefix or word start only (synonyms must not match by accident). */
  wordStart: 'wordStart'
} as const;

export type MatchMode = (typeof MATCH_MODES)[keyof typeof MATCH_MODES];

/** Higher is better; `null` when `query` does not match `text`. */
export function fuzzyScore(
  query: string,
  text: string,
  mode: MatchMode = MATCH_MODES.fuzzy
): number | null {
  const needle = normalizeForSearch(query).trim();
  if (needle.length === 0) {
    return 0;
  }
  const haystack = normalizeForSearch(text);
  // Shorter texts win ties (`Inbox` before `Inbox archive` for "inbox").
  const lengthPenalty = Math.min(haystack.length, 500) / 1000;
  if (haystack === needle) {
    return MATCH_TIERS.exact;
  }
  if (haystack.startsWith(needle)) {
    return MATCH_TIERS.prefix - lengthPenalty;
  }
  const wordStart = wordStartIndex(haystack, needle);
  if (wordStart !== -1) {
    return MATCH_TIERS.wordStart - Math.min(wordStart, 500) - lengthPenalty;
  }
  if (mode === MATCH_MODES.wordStart) {
    return null;
  }
  const substring = haystack.indexOf(needle);
  if (substring !== -1) {
    return MATCH_TIERS.substring - Math.min(substring, 500) - lengthPenalty;
  }
  const compactNeedle = needle.replace(/\s+/g, '');
  const subsequence = subsequenceScore(haystack, compactNeedle);
  return subsequence === null ? null : subsequence - lengthPenalty;
}

/**
 * Best score of `query` against a label (fuzzy) and its keywords (prefix or
 * word start only, ranked below an equal label match).
 */
export function bestFuzzyScore(
  query: string,
  label: string,
  keywords: ReadonlyArray<string> = []
): number | null {
  let best = fuzzyScore(query, label);
  for (const keyword of keywords) {
    const score = fuzzyScore(query, keyword, MATCH_MODES.wordStart);
    if (score !== null && (best === null || score - 1 > best)) {
      best = score - 1;
    }
  }
  return best;
}
