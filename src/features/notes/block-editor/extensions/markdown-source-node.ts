import { Node } from '@tiptap/core';
import { BLOCK_NODES } from './block-schema';

/**
 * A top-level block the block editor cannot edit natively yet: it holds the
 * block's Markdown source as plain text and is edited as text (Enter
 * inserts a line break), like the source the Live editor reveals. Writing
 * it back is its text, so its bytes never change unless the user edits it.
 */
export const MarkdownSourceNode = Node.create({
  name: BLOCK_NODES.markdownSource,

  group: 'block',

  content: 'text*',

  marks: '',

  code: true,

  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-markdown-source]', preserveWhitespace: 'full' }];
  },

  renderHTML() {
    return [
      'div',
      {
        'data-markdown-source': '',
        class: 'block-editor__source',
        spellcheck: 'false'
      },
      0
    ];
  }
});
