import { tags } from '@lezer/highlight';
import type { SyntaxNode } from '@lezer/common';
import type { DelimiterType, MarkdownConfig } from '@lezer/markdown';

/**
 * Text highlight syntax (Obsidian-compatible): `==text==` is a default
 * (yellow) highlight and `=={green}text==` picks one of the named colors.
 * Only the known color names form a tag; anything else after `==`
 * (`=={magenta}text==`) stays part of the highlighted text, rendered in the
 * default color, and the source is never rewritten. Code spans and fenced
 * code never parse inline syntax, so `==` stays literal there.
 *
 * Tree shape: `Highlight` → `HighlightMark` (`==`), optional
 * `HighlightColor` (`{green}`), content…, `HighlightMark` (`==`). A tag
 * after an opener that never closes is left as a stray `HighlightColor`
 * outside any `Highlight`; consumers only read it under a `Highlight`.
 */

export const HIGHLIGHT_COLORS = {
  yellow: 'yellow',
  orange: 'orange',
  red: 'red',
  pink: 'pink',
  purple: 'purple',
  blue: 'blue',
  teal: 'teal',
  green: 'green',
  gray: 'gray'
} as const;

export type HighlightColor =
  (typeof HIGHLIGHT_COLORS)[keyof typeof HIGHLIGHT_COLORS];

/** Toolbar / palette order (rainbow, ending in gray). */
export const HIGHLIGHT_COLOR_ORDER: ReadonlyArray<HighlightColor> =
  Object.values(HIGHLIGHT_COLORS);

/** Written as plain `==text==` (no tag). */
export const DEFAULT_HIGHLIGHT_COLOR: HighlightColor = HIGHLIGHT_COLORS.yellow;

export const HIGHLIGHT_NODES = {
  highlight: 'Highlight',
  mark: 'HighlightMark',
  color: 'HighlightColor'
} as const;

export function isHighlightColor(value: string): value is HighlightColor {
  return (HIGHLIGHT_COLOR_ORDER as ReadonlyArray<string>).includes(value);
}

/** The `{color}` tag written after the opening `==` (empty for the default). */
export function highlightTag(color: HighlightColor): string {
  return color === DEFAULT_HIGHLIGHT_COLOR ? '' : `{${color}}`;
}

/** The color tag node of a `Highlight`, if it has one. */
export function highlightColorNode(highlight: SyntaxNode): SyntaxNode | null {
  const open = highlight.firstChild;
  const next = open?.nextSibling ?? null;
  return open?.name === HIGHLIGHT_NODES.mark &&
    next?.name === HIGHLIGHT_NODES.color
    ? next
    : null;
}

/** Color of a `Highlight` node; `slice` reads document text. */
export function highlightColorOf(
  highlight: SyntaxNode,
  slice: (from: number, to: number) => string
): HighlightColor {
  const tag = highlightColorNode(highlight);
  const name = tag ? slice(tag.from + 1, tag.to - 1) : '';
  return isHighlightColor(name) ? name : DEFAULT_HIGHLIGHT_COLOR;
}

/** Opening and closing `==` of a `Highlight` (both present once parsed). */
export function highlightMarks(
  highlight: SyntaxNode
): { open: SyntaxNode; close: SyntaxNode } | null {
  const open = highlight.firstChild;
  const close = highlight.lastChild;
  if (
    !open ||
    !close ||
    open === close ||
    open.name !== HIGHLIGHT_NODES.mark ||
    close.name !== HIGHLIGHT_NODES.mark
  ) {
    return null;
  }
  return { open, close };
}

const EQUALS = 61; // '='
const OPEN_BRACE = 123; // '{'

const HighlightDelimiter: DelimiterType = {
  resolve: HIGHLIGHT_NODES.highlight,
  mark: HIGHLIGHT_NODES.mark
};

/** Unicode punctuation and symbols (CommonMark flanking rules). */
const PUNCTUATION = /[\p{P}\p{S}]/u;
const COLOR_TAG = /^\{([a-z]+)\}/;

/** Length of a known `{color}` tag at the start of `text`, or 0. */
function colorTagLength(text: string): number {
  const match = COLOR_TAG.exec(text);
  return match && isHighlightColor(match[1]) ? match[0].length : 0;
}

/** Longest tag (`{purple}`) plus the character that follows it. */
const TAG_LOOKAHEAD = 10;

/**
 * `@lezer/markdown` extension adding the `Highlight` inline node. Same
 * flanking rules as GFM strikethrough (`~~`): `==` opens when followed by
 * non-space text and closes when preceded by it; a run of three or more
 * `=` never delimits.
 */
export const highlightSyntax: MarkdownConfig = {
  defineNodes: [
    { name: HIGHLIGHT_NODES.highlight },
    { name: HIGHLIGHT_NODES.mark, style: tags.processingInstruction },
    { name: HIGHLIGHT_NODES.color, style: tags.processingInstruction }
  ],
  parseInline: [
    {
      name: HIGHLIGHT_NODES.highlight,
      parse(cx, next, pos) {
        if (
          next !== EQUALS ||
          cx.char(pos - 1) === EQUALS ||
          cx.char(pos + 1) !== EQUALS ||
          cx.char(pos + 2) === EQUALS
        ) {
          return -1;
        }
        const end = pos + 2;
        const tagLength =
          cx.char(end) === OPEN_BRACE
            ? colorTagLength(
                cx.slice(end, Math.min(cx.end, end + TAG_LOOKAHEAD))
              )
            : 0;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(end + tagLength, end + tagLength + 1);
        const isSpaceBefore = /\s|^$/.test(before);
        const isSpaceAfter = /\s|^$/.test(after);
        const isPunctBefore = PUNCTUATION.test(before);
        const isPunctAfter = PUNCTUATION.test(after);
        const canOpen =
          !isSpaceAfter && (!isPunctAfter || isSpaceBefore || isPunctBefore);
        // A color tag only follows an opener.
        const canClose =
          tagLength === 0 &&
          !isSpaceBefore &&
          (!isPunctBefore || isSpaceAfter || isPunctAfter);
        if (tagLength > 0 && !canOpen) {
          return cx.addDelimiter(HighlightDelimiter, pos, end, false, canClose);
        }
        const delimiterEnd = cx.addDelimiter(
          HighlightDelimiter,
          pos,
          end,
          canOpen,
          canClose
        );
        return tagLength > 0
          ? cx.addElement(cx.elt(HIGHLIGHT_NODES.color, end, end + tagLength))
          : delimiterEnd;
      },
      after: 'Emphasis'
    }
  ]
};
