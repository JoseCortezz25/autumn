import type { MatchRange } from './find-matches';

/**
 * Pure navigation math for find-in-note: which match comes next, which one a
 * new query or an edit lands on, and how far to scroll to show it. Matches
 * are sorted and never overlap, so both their starts and ends ascend and every
 * lookup is a binary search.
 */

export const FIND_DIRECTIONS = {
  next: 1,
  previous: -1
} as const;

export type FindDirection =
  (typeof FIND_DIRECTIONS)[keyof typeof FIND_DIRECTIONS];

/** First index whose value of `key` is `>= pos` (`matches.length` if none). */
function lowerBound(
  matches: ReadonlyArray<MatchRange>,
  pos: number,
  key: 'from' | 'to'
): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (matches[middle][key] < pos) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** Index of the first match that ends after `pos` (`matches.length` if none). */
export function firstMatchEndingAfter(
  matches: ReadonlyArray<MatchRange>,
  pos: number
): number {
  return lowerBound(matches, pos + 1, 'to');
}

/**
 * The match a search starting at `pos` lands on: the first one starting at or
 * after it, wrapping to the first match; `null` when there are none. A new
 * query searches from its anchor; after an edit, the active match is looked
 * up again from its mapped start, so it stays active while it still matches.
 */
export function matchIndexFrom(
  matches: ReadonlyArray<MatchRange>,
  pos: number
): number | null {
  if (matches.length === 0) {
    return null;
  }
  const index = lowerBound(matches, pos, 'from');
  return index < matches.length ? index : 0;
}

export interface FindSelection {
  from: number;
  to: number;
}

/**
 * The match `direction` moves to from `selection`, wrapping at both ends.
 * Next: the first match after the selection start; one starting exactly at
 * an empty caret counts, the selected match itself does not. Previous: the
 * last match starting before the selection start. Navigating selects the
 * match, so stepping from it walks the list; after the caret moves elsewhere,
 * the search continues from there.
 */
export function stepMatchIndex(
  matches: ReadonlyArray<MatchRange>,
  selection: FindSelection,
  direction: FindDirection
): number | null {
  if (matches.length === 0) {
    return null;
  }
  const atStart = lowerBound(matches, selection.from, 'from');
  if (direction === FIND_DIRECTIONS.previous) {
    return atStart > 0 ? atStart - 1 : matches.length - 1;
  }
  const isCaret = selection.from === selection.to;
  const startsAtCaret =
    atStart < matches.length && matches[atStart].from === selection.from;
  const index = isCaret || !startsAtCaret ? atStart : atStart + 1;
  return index < matches.length ? index : 0;
}

export const SCROLL_STRATEGIES = {
  /** Fully visible: leave the scroll position alone. */
  none: 'none',
  /** Partly visible: scroll just enough. */
  nearest: 'nearest',
  /** Off-screen (or not drawn yet): center it. */
  center: 'center'
} as const;

export type ScrollStrategy =
  (typeof SCROLL_STRATEGIES)[keyof typeof SCROLL_STRATEGIES];

export interface VerticalBounds {
  top: number;
  bottom: number;
}

/**
 * How to bring a match into view. `rect` is the match's on-screen box (`null`
 * when it is outside the rendered part of the editor); `visible` is the part
 * of the screen the editor content can be seen in.
 */
export function scrollStrategyFor(
  rect: VerticalBounds | null,
  visible: VerticalBounds
): ScrollStrategy {
  if (!rect) {
    return SCROLL_STRATEGIES.center;
  }
  if (rect.top >= visible.top && rect.bottom <= visible.bottom) {
    return SCROLL_STRATEGIES.none;
  }
  if (rect.bottom <= visible.top || rect.top >= visible.bottom) {
    return SCROLL_STRATEGIES.center;
  }
  return SCROLL_STRATEGIES.nearest;
}
