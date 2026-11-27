import { Emoji, GFM, Subscript, Superscript, parser } from '@lezer/markdown';
import { highlightSyntax } from '../../editor/highlight-syntax';
import { underlineSyntax } from '../../editor/underline-syntax';

/**
 * The note Markdown dialect as a standalone `@lezer/markdown` parser: the same
 * grammar the CodeMirror editor uses (`markdownLanguage` from
 * `@codemirror/lang-markdown`, i.e. CommonMark + GFM + Subscript + Superscript
 * + Emoji, plus the app's `==highlight==` and `++underline++` syntax).
 *
 * The block editor splits notes into blocks with this parser so its block
 * boundaries are exactly the ones the Raw/Live editor and the PDF export see.
 * It needs no editor state or DOM, so it also runs in scripts and tests.
 */
export const noteMarkdownParser = parser.configure([
  GFM,
  Subscript,
  Superscript,
  Emoji,
  highlightSyntax,
  underlineSyntax
]);
