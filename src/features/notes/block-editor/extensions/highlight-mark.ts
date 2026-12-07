import { Mark, markInputRule, mergeAttributes } from '@tiptap/core';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  isHighlightColor
} from '../../editor/highlight-syntax';
import type { HighlightColor } from '../../editor/highlight-syntax';
import { BLOCK_MARKS } from './block-schema';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    highlight: {
      /**
       * Toggles the default (yellow, untagged) highlight, like `⌘⇧H` in the
       * Raw/Live editor.
       */
      toggleHighlight: () => ReturnType;
    };
  }
}

/** `==text==` typed with its closing `==`. */
const INPUT_PATTERN = /(?:^|[^=])(==(?!\s)([^=]+?)(?<!\s)==)$/;

/**
 * Text highlight: `==text==` (default yellow) or `=={color}text==`.
 * `color` is the tag written in the source: `null` for no tag, so
 * `=={yellow}x==` and `==x==` both keep their bytes.
 */
export const HighlightMark = Mark.create({
  name: BLOCK_MARKS.highlight,

  /** One `==` span holds one style: a highlight replaces a text color. */
  excludes: `${BLOCK_MARKS.highlight} ${BLOCK_MARKS.textColor}`,

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const color = element.getAttribute('data-color');
          return color && isHighlightColor(color) ? color : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const color = attributes.color;
          const shown: HighlightColor =
            typeof color === 'string' && isHighlightColor(color)
              ? color
              : DEFAULT_HIGHLIGHT_COLOR;
          return {
            'data-color': shown,
            class: `block-editor__highlight block-editor__highlight--${shown}`
          };
        }
      }
    };
  },

  parseHTML() {
    return [{ tag: 'mark' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      toggleHighlight:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name, { color: null })
    };
  },

  addInputRules() {
    return [markInputRule({ find: INPUT_PATTERN, type: this.type })];
  }
});
