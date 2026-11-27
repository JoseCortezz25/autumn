import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { BLOCK_NODES } from './block-schema';

export interface BlockPlaceholderOptions {
  text: string;
}

const placeholderKey = new PluginKey('blockPlaceholder');

/**
 * Shows `text` in an empty note (one empty paragraph), like the Live
 * editor's placeholder. The text is a decoration attribute read by CSS, so
 * it is never part of the document.
 */
export const BlockPlaceholder = Extension.create<BlockPlaceholderOptions>({
  name: 'blockPlaceholder',

  addOptions() {
    return { text: '' };
  },

  addProseMirrorPlugins() {
    const { text } = this.options;
    return [
      new Plugin({
        key: placeholderKey,
        props: {
          decorations: state => {
            const { doc } = state;
            const first = doc.firstChild;
            if (
              !text ||
              doc.childCount !== 1 ||
              !first ||
              first.type.name !== BLOCK_NODES.paragraph ||
              first.childCount !== 0
            ) {
              return null;
            }
            return DecorationSet.create(doc, [
              Decoration.node(0, first.nodeSize, {
                class: 'block-editor__placeholder',
                'data-placeholder': text
              })
            ]);
          }
        }
      })
    ];
  }
});
