import { normalizeLinkKey } from './wikilink';

export interface RankedTitle<T> {
  item: T;
  score: number;
}

/** Higher is better; `null` means "does not match". */
function scoreTitle(title: string, query: string): number | null {
  if (query === '') {
    return 0;
  }
  const key = normalizeLinkKey(title);
  if (key === query) {
    return 1000;
  }
  if (key.startsWith(query)) {
    return 800 - Math.min(key.length, 200);
  }
  const wordStart = key.indexOf(` ${query}`);
  if (wordStart >= 0) {
    return 600 - wordStart;
  }
  const index = key.indexOf(query);
  if (index >= 0) {
    return 400 - index;
  }
  // Subsequence ("fuzzy-ish"): every query character in order.
  let position = 0;
  let gaps = 0;
  for (const character of query) {
    const found = key.indexOf(character, position);
    if (found < 0) {
      return null;
    }
    gaps += found - position;
    position = found + character.length;
  }
  return 200 - Math.min(gaps, 199);
}

/**
 * Titles matching `query` for `[[` autocomplete: exact, then prefix, then
 * word-prefix, then substring, then in-order subsequence matches. Ties keep
 * alphabetical order.
 */
export function rankTitleCompletions<T>(
  items: ReadonlyArray<T>,
  query: string,
  titleOf: (item: T) => string,
  limit = 50
): T[] {
  const normalizedQuery = normalizeLinkKey(query);
  const ranked: RankedTitle<T>[] = [];
  for (const item of items) {
    const score = scoreTitle(titleOf(item), normalizedQuery);
    if (score !== null) {
      ranked.push({ item, score });
    }
  }
  return ranked
    .sort(
      (a, b) =>
        b.score - a.score || titleOf(a.item).localeCompare(titleOf(b.item))
    )
    .slice(0, limit)
    .map(entry => entry.item);
}
