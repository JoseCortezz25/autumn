import { Tag, tags } from '@lezer/highlight';
import type { DelimiterType, MarkdownConfig } from '@lezer/markdown';

/**
 * Underline syntax: `++text++` (no raw HTML, so no `<u>`). Same flanking
 * rules as GFM strikethrough (`~~`): `++` opens when followed by non-space
 * text and closes when preceded by it, so `C++ and D++` stays literal; a
 * run of three or more `+` never delimits. Code spans and fenced code never
 * parse inline syntax, so `++` stays literal there.
 *
 * Tree shape: `Underline` → `UnderlineMark` (`++`), content…,
 * `UnderlineMark` (`++`).
 */

export const UNDERLINE_NODES = {
  underline: 'Underline',
  mark: 'UnderlineMark'
} as const;

/** Highlight tag of underlined text (raw-mode token class `tok-underline`). */
export const underlineTag = Tag.define();

const PLUS = 43; // '+'

const UnderlineDelimiter: DelimiterType = {
  resolve: UNDERLINE_NODES.underline,
  mark: UNDERLINE_NODES.mark
};

/** Unicode punctuation and symbols (CommonMark flanking rules). */
const PUNCTUATION = /[\p{P}\p{S}]/u;

/** `@lezer/markdown` extension adding the `Underline` inline node. */
export const underlineSyntax: MarkdownConfig = {
  defineNodes: [
    { name: UNDERLINE_NODES.underline, style: underlineTag },
    { name: UNDERLINE_NODES.mark, style: tags.processingInstruction }
  ],
  parseInline: [
    {
      name: UNDERLINE_NODES.underline,
      parse(cx, next, pos) {
        if (
          next !== PLUS ||
          cx.char(pos - 1) === PLUS ||
          cx.char(pos + 1) !== PLUS ||
          cx.char(pos + 2) === PLUS
        ) {
          return -1;
        }
        const end = pos + 2;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(end, end + 1);
        const isSpaceBefore = /\s|^$/.test(before);
        const isSpaceAfter = /\s|^$/.test(after);
        const isPunctBefore = PUNCTUATION.test(before);
        const isPunctAfter = PUNCTUATION.test(after);
        return cx.addDelimiter(
          UnderlineDelimiter,
          pos,
          end,
          !isSpaceAfter && (!isPunctAfter || isSpaceBefore || isPunctBefore),
          !isSpaceBefore && (!isPunctBefore || isSpaceAfter || isPunctAfter)
        );
      },
      after: 'Emphasis'
    }
  ]
};
