import { codePointAt, codePointSize, fromCodePoint } from '@codemirror/state';

/**
 * Filtering and ordering of the `/` block menu, exactly as the Live editor's
 * CodeMirror autocompletion does it (`@codemirror/autocomplete` 6.20:
 * `FuzzyMatcher` scores plus each option's `boost`, then the label), so a
 * query lists the same blocks in the same order in both editors. CodeMirror
 * does not export its matcher; this is a faithful port of it (MIT licence),
 * checked against the real autocompletion in `block-editor-slash.test.ts`.
 */

/** Score penalties of CodeMirror's matcher (more negative = worse). */
const PENALTY = {
  gap: -1100,
  notStart: -700,
  caseFold: -200,
  byWord: -100,
  notFull: -100
} as const;

const CHAR_TYPES = { nonWord: 0, upper: 1, lower: 2 } as const;

/** The longest label prefix the matcher looks at. */
const SCAN_LIMIT = 200;

export interface FuzzyMatch {
  score: number;
  /** `from, to` pairs of the label's matched characters. */
  matched: number[];
}

function charType(code: number): number {
  if (code < 0xff) {
    if ((code >= 48 && code <= 57) || (code >= 97 && code <= 122)) {
      return CHAR_TYPES.lower;
    }
    return code >= 65 && code <= 90 ? CHAR_TYPES.upper : CHAR_TYPES.nonWord;
  }
  const char = fromCodePoint(code);
  if (char !== char.toLowerCase()) {
    return CHAR_TYPES.upper;
  }
  return char !== char.toUpperCase() ? CHAR_TYPES.lower : CHAR_TYPES.nonWord;
}

/** Matches labels against one typed pattern (CodeMirror's `FuzzyMatcher`). */
export class FuzzyMatcher {
  private readonly chars: number[] = [];
  private readonly folded: number[] = [];
  private readonly isAstral: boolean;
  /**
   * Position buffers reused by every `match` call, as CodeMirror does: a
   * word scored after a longer one sees its leftover entries (they decide
   * whether a by-word match counts as adjacent), so options must be matched
   * in menu order to score exactly alike.
   */
  private readonly any: number[] = [];
  private readonly precise: number[] = [];
  private readonly byWord: number[] = [];

  constructor(private readonly pattern: string) {
    for (let index = 0; index < pattern.length;) {
      const char = codePointAt(pattern, index);
      const size = codePointSize(char);
      this.chars.push(char);
      const part = pattern.slice(index, index + size);
      const upper = part.toUpperCase();
      this.folded.push(
        codePointAt(upper === part ? part.toLowerCase() : upper, 0)
      );
      index += size;
    }
    this.isAstral = pattern.length !== this.chars.length;
  }

  /** The match of `word`, or `null` when it does not match. */
  match(word: string): FuzzyMatch | null {
    const { chars, folded, pattern, any, precise, byWord } = this;
    if (pattern.length === 0) {
      return { score: PENALTY.notFull, matched: [] };
    }
    if (word.length < pattern.length) {
      return null;
    }
    // Single-character queries only match at the start.
    if (chars.length === 1) {
      const first = codePointAt(word, 0);
      const firstSize = codePointSize(first);
      let score = firstSize === word.length ? 0 : PENALTY.notFull;
      if (first !== chars[0]) {
        if (first !== folded[0]) {
          return null;
        }
        score += PENALTY.caseFold;
      }
      return { score, matched: [0, firstSize] };
    }
    const direct = word.indexOf(pattern);
    if (direct === 0) {
      return {
        score: word.length === pattern.length ? 0 : PENALTY.notFull,
        matched: [0, pattern.length]
      };
    }
    const length = chars.length;
    let anyTo = 0;
    if (direct < 0) {
      for (
        let index = 0, end = Math.min(word.length, SCAN_LIMIT);
        index < end && anyTo < length;
      ) {
        const next = codePointAt(word, index);
        if (next === chars[anyTo] || next === folded[anyTo]) {
          any[anyTo++] = index;
        }
        index += codePointSize(next);
      }
      if (anyTo < length) {
        return null;
      }
    }
    let preciseTo = 0;
    let byWordTo = 0;
    let isByWordFolded = false;
    let adjacentTo = 0;
    let adjacentStart = -1;
    let adjacentEnd = -1;
    const hasLower = /[a-z]/.test(word);
    let isWordAdjacent = true;
    for (
      let index = 0,
        end = Math.min(word.length, SCAN_LIMIT),
        previousType: number = CHAR_TYPES.nonWord;
      index < end && byWordTo < length;
    ) {
      const next = codePointAt(word, index);
      if (direct < 0) {
        if (preciseTo < length && next === chars[preciseTo]) {
          precise[preciseTo++] = index;
        }
        if (adjacentTo < length) {
          if (next === chars[adjacentTo] || next === folded[adjacentTo]) {
            if (adjacentTo === 0) {
              adjacentStart = index;
            }
            adjacentEnd = index + 1;
            adjacentTo += 1;
          } else {
            adjacentTo = 0;
          }
        }
      }
      const type = charType(next);
      if (
        index === 0 ||
        (type === CHAR_TYPES.upper && hasLower) ||
        (previousType === CHAR_TYPES.nonWord && type !== CHAR_TYPES.nonWord)
      ) {
        if (chars[byWordTo] === next) {
          byWord[byWordTo++] = index;
        } else if (folded[byWordTo] === next) {
          isByWordFolded = true;
          byWord[byWordTo++] = index;
        } else if (byWord.length > 0) {
          isWordAdjacent = false;
        }
      }
      previousType = type;
      index += codePointSize(next);
    }
    if (byWordTo === length && byWord[0] === 0 && isWordAdjacent) {
      return this.result(
        PENALTY.byWord + (isByWordFolded ? PENALTY.caseFold : 0),
        byWord,
        word
      );
    }
    if (adjacentTo === length && adjacentStart === 0) {
      return {
        score:
          PENALTY.caseFold -
          word.length +
          (adjacentEnd === word.length ? 0 : PENALTY.notFull),
        matched: [0, adjacentEnd]
      };
    }
    if (direct > -1) {
      return {
        score: PENALTY.notStart - word.length,
        matched: [direct, direct + pattern.length]
      };
    }
    if (adjacentTo === length) {
      return {
        score: PENALTY.caseFold + PENALTY.notStart - word.length,
        matched: [adjacentStart, adjacentEnd]
      };
    }
    if (byWordTo === length) {
      return this.result(
        PENALTY.byWord +
          (isByWordFolded ? PENALTY.caseFold : 0) +
          PENALTY.notStart +
          (isWordAdjacent ? 0 : PENALTY.gap),
        byWord,
        word
      );
    }
    return chars.length === 2
      ? null
      : this.result(
          (any[0] ? PENALTY.notStart : 0) + PENALTY.caseFold + PENALTY.gap,
          any,
          word
        );
  }

  private result(score: number, positions: number[], word: string) {
    const matched: number[] = [];
    let count = 0;
    for (const position of positions) {
      const to =
        position +
        (this.isAstral ? codePointSize(codePointAt(word, position)) : 1);
      if (count > 0 && matched[count - 1] === position) {
        matched[count - 1] = to;
      } else {
        matched[count++] = position;
        matched[count++] = to;
      }
    }
    return { score: score - word.length, matched };
  }
}

export interface RankedOption<TOption> {
  option: TOption;
  /** `from, to` pairs of the label's characters the query matched. */
  matched: number[];
}

/**
 * The options whose label matches `query`, best first: CodeMirror's score
 * plus `boost`, ties by label (`localeCompare`), as its completion list
 * orders them (the menu's labels are unique, so nothing is deduplicated).
 */
export function rankOptions<TOption>(
  options: ReadonlyArray<TOption>,
  query: string,
  describe: (option: TOption) => { label: string; boost: number }
): Array<RankedOption<TOption>> {
  const matcher = new FuzzyMatcher(query);
  const scored: Array<RankedOption<TOption> & { score: number }> = [];
  for (const option of options) {
    const { label, boost } = describe(option);
    const match = matcher.match(label);
    if (match) {
      scored.push({
        option,
        matched: match.matched,
        score: match.score + boost
      });
    }
  }
  scored.sort(
    (left, right) =>
      right.score - left.score ||
      describe(left.option).label.localeCompare(describe(right.option).label)
  );
  return scored.map(({ option, matched }) => ({ option, matched }));
}
