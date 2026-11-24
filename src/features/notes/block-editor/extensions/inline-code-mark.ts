import { Mark, markInputRule, mergeAttributes } from '@tiptap/core';
import { BLOCK_MARKS, MARKDOWN_STYLE_DEFAULTS } from './block-schema';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inlineCode: {
      /** Toggles inline code (`` `text` ``) on the selection. */
      toggleInlineCode: () => ReturnType;
    };
  }
}

/** `` `code` `` typed with its closing backtick. */
const INPUT_PATTERN = /(^|[^`])`([^`]+)`(?!`)$/;

/**
 * Inline code (`` `text` ``). Unlike StarterKit's code mark it can be
 * combined with other marks, because Markdown can (`` **`x`** `` is bold
 * code). `delimiter` keeps the backtick run it was written with
 * (``` `` a ` b `` ```).
 */
export const InlineCodeMark = Mark.create({
  name: BLOCK_MARKS.code,

  code: true,

  addAttributes() {
    return {
      delimiter: {
        default: MARKDOWN_STYLE_DEFAULTS.codeDelimiter,
        rendered: false,
        keepOnSplit: true
      }
    };
  },

  parseHTML() {
    return [{ tag: 'code' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'code',
      mergeAttributes(HTMLAttributes, { class: 'block-editor__inline-code' }),
      0
    ];
  },

  addCommands() {
    return {
      toggleInlineCode:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name)
    };
  },

  addInputRules() {
    return [markInputRule({ find: INPUT_PATTERN, type: this.type })];
  }
});
