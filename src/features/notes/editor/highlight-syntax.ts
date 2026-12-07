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
 * Text color uses the same delimiter with a `:text` tag:
 * `=={red:text}words==` colors the text itself and paints no background.
 * One `==` span carries one style, so text is either highlighted or
 * colored, never both. Any lowercase name forms a text tag; a name that is
 * not a palette color (`=={magenta:text}x==`) renders as uncolored text and
 * the source is never rewritten.
 *
 * Tree shape: `Highlight` → `HighlightMark` (`==`), optional
 * `HighlightColor` (`{green}`) or `TextColor` (`{red:text}`), content…,
 * `HighlightMark` (`==`). A tag after an opener that never closes is left
 * as a stray tag node outside any `Highlight`; consumers only read it under
 * a `Highlight`.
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
  color: 'HighlightColor',
  textColor: 'TextColor'
} as const;

/** What a `==` span paints: a background highlight or the text color. */
export const COLOR_SPAN_KINDS = {
  highlight: 'highlight',
  text: 'text'
} as const;

export type ColorSpanKind =
  (typeof COLOR_SPAN_KINDS)[keyof typeof COLOR_SPAN_KINDS];

/**
 * Style of one `==` span. A text color is `null` when its tag names no
 * palette color (the text stays uncolored).
 */
export type ColorSpanStyle =
  | { kind: typeof COLOR_SPAN_KINDS.highlight; color: HighlightColor }
  | { kind: typeof COLOR_SPAN_KINDS.text; color: HighlightColor | null };

/** Suffix that turns a color tag into a text color tag. */
const TEXT_COLOR_SUFFIX = ':text';

export function isHighlightColor(value: string): value is HighlightColor {
  return (HIGHLIGHT_COLOR_ORDER as ReadonlyArray<string>).includes(value);
}

/** The `{color}` tag written after the opening `==` (empty for the default). */
export function highlightTag(color: HighlightColor): string {
  return color === DEFAULT_HIGHLIGHT_COLOR ? '' : `{${color}}`;
}

/** The `{red:text}` tag written after the opening `==`. */
export function textColorTag(color: HighlightColor): string {
  return `{${color}${TEXT_COLOR_SUFFIX}}`;
}

/** The tag a `==` span is written with for `style`. */
export function colorSpanTag(style: ColorSpanStyle): string {
  if (style.kind === COLOR_SPAN_KINDS.highlight) {
    return highlightTag(style.color);
  }
  return style.color === null ? '' : textColorTag(style.color);
}

/** Whether two span styles are the same (kind and color). */
export function isSameColorSpanStyle(
  a: ColorSpanStyle,
  b: ColorSpanStyle
): boolean {
  return a.kind === b.kind && a.color === b.color;
}

/** The tag node (`HighlightColor` or `TextColor`) of a `Highlight`. */
export function highlightTagNode(highlight: SyntaxNode): SyntaxNode | null {
  const open = highlight.firstChild;
  const next = open?.nextSibling ?? null;
  return open?.name === HIGHLIGHT_NODES.mark &&
    (next?.name === HIGHLIGHT_NODES.color ||
      next?.name === HIGHLIGHT_NODES.textColor)
    ? next
    : null;
}

/** The background color tag node of a `Highlight`, if it has one. */
export function highlightColorNode(highlight: SyntaxNode): SyntaxNode | null {
  const tag = highlightTagNode(highlight);
  return tag?.name === HIGHLIGHT_NODES.color ? tag : null;
}

/** Style of a `Highlight` node; `slice` reads document text. */
export function colorSpanStyleOf(
  highlight: SyntaxNode,
  slice: (from: number, to: number) => string
): ColorSpanStyle {
  const tag = highlightTagNode(highlight);
  if (tag?.name === HIGHLIGHT_NODES.textColor) {
    const name = slice(tag.from + 1, tag.to - 1 - TEXT_COLOR_SUFFIX.length);
    return {
      kind: COLOR_SPAN_KINDS.text,
      color: isHighlightColor(name) ? name : null
    };
  }
  return {
    kind: COLOR_SPAN_KINDS.highlight,
    color: highlightColorOf(highlight, slice)
  };
}

/**
 * Background color of a `Highlight` node; `slice` reads document text. A
 * text-color span reads as the default here: use `colorSpanStyleOf`.
 */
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
/** Longest name a text color tag may hold (`{name:text}`). */
const MAX_TAG_NAME_LENGTH = 16;
const COLOR_TAG = new RegExp(
  `^\\{([a-z]{1,${MAX_TAG_NAME_LENGTH}})(${TEXT_COLOR_SUFFIX})?\\}`
);

interface ColorTagMatch {
  length: number;
  node: typeof HIGHLIGHT_NODES.color | typeof HIGHLIGHT_NODES.textColor;
}

/**
 * The tag at the start of `text`: a known `{color}` or any `{name:text}`.
 * Anything else is not a tag (it stays part of the highlighted text).
 */
function colorTagAt(text: string): ColorTagMatch | null {
  const match = COLOR_TAG.exec(text);
  if (!match) {
    return null;
  }
  if (match[2]) {
    return { length: match[0].length, node: HIGHLIGHT_NODES.textColor };
  }
  return isHighlightColor(match[1])
    ? { length: match[0].length, node: HIGHLIGHT_NODES.color }
    : null;
}

/** Longest tag (`{name:text}`) plus the character that follows it. */
const TAG_LOOKAHEAD = MAX_TAG_NAME_LENGTH + TEXT_COLOR_SUFFIX.length + 3;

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
    { name: HIGHLIGHT_NODES.color, style: tags.processingInstruction },
    { name: HIGHLIGHT_NODES.textColor, style: tags.processingInstruction }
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
        const tag =
          cx.char(end) === OPEN_BRACE
            ? colorTagAt(cx.slice(end, Math.min(cx.end, end + TAG_LOOKAHEAD)))
            : null;
        const tagLength = tag?.length ?? 0;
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
        return tag
          ? cx.addElement(cx.elt(tag.node, end, end + tagLength))
          : delimiterEnd;
      },
      after: 'Emphasis'
    }
  ]
};
