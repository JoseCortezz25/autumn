import { classHighlighter, tagHighlighter, tags } from '@lezer/highlight';
import type { Highlighter } from '@lezer/highlight';
import { underlineTag } from './underline-syntax';

/**
 * Token classes (`tok-*`) of the note editors. The CodeMirror editor
 * installs them as syntax highlighters; the block editor runs the same
 * highlighters over fenced code (`highlightTree`), so both color code with
 * the same classes and the same stylesheet rules (`markdown-editor.css`).
 */

/**
 * Markdown-specific token classes on top of `classHighlighter` (raw-mode
 * styling: heading levels, strike, underline, quotes, rules, code, syntax
 * marks).
 */
export const markdownHighlighter: Highlighter = tagHighlighter([
  { tag: tags.heading1, class: 'tok-h1' },
  { tag: tags.heading2, class: 'tok-h2' },
  { tag: tags.heading3, class: 'tok-h3' },
  { tag: tags.strikethrough, class: 'tok-strikethrough' },
  { tag: underlineTag, class: 'tok-underline' },
  { tag: tags.contentSeparator, class: 'tok-hr' },
  { tag: tags.monospace, class: 'tok-monospace' },
  { tag: tags.processingInstruction, class: 'tok-mark' }
]);

/**
 * Code-token classes `classHighlighter` lacks (function names, HTML tags and
 * attributes), so fenced code in other languages can color them apart.
 */
export const codeHighlighter: Highlighter = tagHighlighter([
  { tag: tags.function(tags.variableName), class: 'tok-function' },
  { tag: tags.function(tags.propertyName), class: 'tok-function' },
  { tag: tags.tagName, class: 'tok-tagName' },
  { tag: tags.attributeName, class: 'tok-attributeName' }
]);

/** Every highlighter of the note editors, in the order they are installed. */
export const NOTE_HIGHLIGHTERS: ReadonlyArray<Highlighter> = [
  classHighlighter,
  markdownHighlighter,
  codeHighlighter
];
