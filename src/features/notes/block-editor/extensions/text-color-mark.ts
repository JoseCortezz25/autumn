import { Mark, mergeAttributes } from '@tiptap/core';
import { isHighlightColor } from '../../editor/highlight-syntax';
import { BLOCK_MARKS } from './block-schema';

/**
 * Text color: `=={red:text}text==`. It paints the text, never a
 * background. `color` is always a palette color: a tag naming any other
 * color keeps its paragraph as Markdown source, so its bytes never change.
 * It excludes the highlight mark: one `==` span holds one style.
 */
export const TextColorMark = Mark.create({
  name: BLOCK_MARKS.textColor,

  excludes: `${BLOCK_MARKS.textColor} ${BLOCK_MARKS.highlight}`,

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const color = element.getAttribute('data-text-color');
          return color && isHighlightColor(color) ? color : null;
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const color = attributes.color;
          if (typeof color !== 'string' || !isHighlightColor(color)) {
            return {};
          }
          return {
            'data-text-color': color,
            class: `block-editor__text-color block-editor__text-color--${color}`
          };
        }
      }
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-text-color]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  }
});
