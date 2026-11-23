import { describe, expect, it } from 'vitest';
import {
  FIND_DIRECTIONS,
  SCROLL_STRATEGIES,
  firstMatchEndingAfter,
  matchIndexFrom,
  scrollStrategyFor,
  stepMatchIndex
} from './find-navigation';

/** Matches at 10–13, 20–23 and 30–33. */
const MATCHES = [
  { from: 10, to: 13 },
  { from: 20, to: 23 },
  { from: 30, to: 33 }
];

const caret = (pos: number) => ({ from: pos, to: pos });

describe('stepMatchIndex', () => {
  it('walks forward and backward from a selected match', () => {
    expect(stepMatchIndex(MATCHES, MATCHES[0], FIND_DIRECTIONS.next)).toBe(1);
    expect(stepMatchIndex(MATCHES, MATCHES[1], FIND_DIRECTIONS.next)).toBe(2);
    expect(stepMatchIndex(MATCHES, MATCHES[2], FIND_DIRECTIONS.previous)).toBe(
      1
    );
    expect(stepMatchIndex(MATCHES, MATCHES[1], FIND_DIRECTIONS.previous)).toBe(
      0
    );
  });

  it('wraps around at both ends', () => {
    expect(stepMatchIndex(MATCHES, MATCHES[2], FIND_DIRECTIONS.next)).toBe(0);
    expect(stepMatchIndex(MATCHES, MATCHES[0], FIND_DIRECTIONS.previous)).toBe(
      2
    );
    expect(stepMatchIndex(MATCHES, caret(40), FIND_DIRECTIONS.next)).toBe(0);
    expect(stepMatchIndex(MATCHES, caret(0), FIND_DIRECTIONS.previous)).toBe(2);
  });

  it('continues from the caret after it moved', () => {
    expect(stepMatchIndex(MATCHES, caret(15), FIND_DIRECTIONS.next)).toBe(1);
    expect(stepMatchIndex(MATCHES, caret(15), FIND_DIRECTIONS.previous)).toBe(
      0
    );
    // A caret right at a match start: that match is next, the one before
    // it is previous.
    expect(stepMatchIndex(MATCHES, caret(20), FIND_DIRECTIONS.next)).toBe(1);
    expect(stepMatchIndex(MATCHES, caret(20), FIND_DIRECTIONS.previous)).toBe(
      0
    );
    // Inside a match: the next one starts after the caret.
    expect(stepMatchIndex(MATCHES, caret(21), FIND_DIRECTIONS.next)).toBe(2);
    expect(stepMatchIndex(MATCHES, caret(21), FIND_DIRECTIONS.previous)).toBe(
      1
    );
  });

  it('steps through a single match and returns null without matches', () => {
    const single = [{ from: 5, to: 8 }];
    expect(stepMatchIndex(single, single[0], FIND_DIRECTIONS.next)).toBe(0);
    expect(stepMatchIndex(single, single[0], FIND_DIRECTIONS.previous)).toBe(0);
    expect(stepMatchIndex([], caret(0), FIND_DIRECTIONS.next)).toBeNull();
    expect(stepMatchIndex([], caret(0), FIND_DIRECTIONS.previous)).toBeNull();
  });

  it('handles adjacent matches', () => {
    const adjacent = [
      { from: 0, to: 2 },
      { from: 2, to: 4 }
    ];
    expect(stepMatchIndex(adjacent, adjacent[0], FIND_DIRECTIONS.next)).toBe(1);
    expect(
      stepMatchIndex(adjacent, adjacent[1], FIND_DIRECTIONS.previous)
    ).toBe(0);
  });
});

describe('matchIndexFrom', () => {
  it('lands on the first match at or after the position, wrapping', () => {
    expect(matchIndexFrom(MATCHES, 0)).toBe(0);
    expect(matchIndexFrom(MATCHES, 10)).toBe(0);
    expect(matchIndexFrom(MATCHES, 11)).toBe(1);
    expect(matchIndexFrom(MATCHES, 30)).toBe(2);
    expect(matchIndexFrom(MATCHES, 31)).toBe(0);
    expect(matchIndexFrom([], 5)).toBeNull();
  });

  it('keeps the active match by its mapped start after an edit', () => {
    // Active was the match at 20; three characters were typed before it.
    const afterEdit = [
      { from: 10, to: 13 },
      { from: 23, to: 26 },
      { from: 33, to: 36 }
    ];
    expect(matchIndexFrom(afterEdit, 23)).toBe(1);
    // The active match was edited away: the next one becomes active.
    const withoutIt = [
      { from: 10, to: 13 },
      { from: 33, to: 36 }
    ];
    expect(matchIndexFrom(withoutIt, 23)).toBe(1);
  });
});

describe('firstMatchEndingAfter', () => {
  it('finds the first match visible from a position', () => {
    expect(firstMatchEndingAfter(MATCHES, 0)).toBe(0);
    expect(firstMatchEndingAfter(MATCHES, 12)).toBe(0);
    expect(firstMatchEndingAfter(MATCHES, 13)).toBe(1);
    expect(firstMatchEndingAfter(MATCHES, 33)).toBe(3);
  });
});

describe('scrollStrategyFor', () => {
  const visible = { top: 100, bottom: 500 };

  it('leaves a fully visible match where it is', () => {
    expect(scrollStrategyFor({ top: 200, bottom: 220 }, visible)).toBe(
      SCROLL_STRATEGIES.none
    );
  });

  it('scrolls a partly visible match just enough', () => {
    expect(scrollStrategyFor({ top: 90, bottom: 110 }, visible)).toBe(
      SCROLL_STRATEGIES.nearest
    );
    expect(scrollStrategyFor({ top: 490, bottom: 510 }, visible)).toBe(
      SCROLL_STRATEGIES.nearest
    );
  });

  it('centers an off-screen or undrawn match', () => {
    expect(scrollStrategyFor({ top: 20, bottom: 40 }, visible)).toBe(
      SCROLL_STRATEGIES.center
    );
    expect(scrollStrategyFor({ top: 900, bottom: 920 }, visible)).toBe(
      SCROLL_STRATEGIES.center
    );
    expect(scrollStrategyFor(null, visible)).toBe(SCROLL_STRATEGIES.center);
  });
});
