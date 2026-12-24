import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  BLOCK_NODES,
  LIST_NUMBERING,
  MARKDOWN_STYLE_DEFAULTS
} from './block-schema';

/**
 * Ordered list markers as the Live editor shows them (P-LST-02): the marker
 * the note is written with (`3.`, `10)`, a repeated `1.`), muted, with
 * tabular digits, right-aligned in a column as wide as the list's widest
 * `N. ` (in 0.75em units, at least 2, at most 8), so "9." and "10." share
 * one text column. The numbers are the ones the renderer writes.
 */

/** Width units of a marker: its characters plus the space after it. */
const MIN_UNITS = 2;
const MAX_UNITS = 8;

/** The markers of an ordered list, as `renderList` writes them. */
export function orderedMarkersOf(list: ProseMirrorNode): string[] {
  const start = typeof list.attrs.start === 'number' ? list.attrs.start : 1;
  const delimiter =
    typeof list.attrs.delimiter === 'string' && list.attrs.delimiter !== ''
      ? list.attrs.delimiter
      : MARKDOWN_STYLE_DEFAULTS.orderedDelimiter;
  const isRepeated = list.attrs.numbering === LIST_NUMBERING.repeat;
  const markers: string[] = [];
  list.forEach((item, _offset, index) => {
    const customNumber =
      typeof item.attrs.orderNumber === 'number'
        ? item.attrs.orderNumber
        : null;
    const value = customNumber ?? (isRepeated ? start : start + index);
    markers.push(`${value}${delimiter}`);
  });
  return markers;
}

function buildMarkerDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name !== BLOCK_NODES.orderedList) {
      return !node.isTextblock && !node.isAtom;
    }
    const markers = orderedMarkersOf(node);
    const units = Math.min(
      MAX_UNITS,
      Math.max(MIN_UNITS, ...markers.map(marker => marker.length + 1))
    );
    decorations.push(
      Decoration.node(position, position + node.nodeSize, {
        class: `block-editor__ol--w${units}`
      })
    );
    node.forEach((item, offset, index) => {
      const from = position + 1 + offset;
      decorations.push(
        Decoration.node(from, from + item.nodeSize, {
          'data-marker': markers[index]
        })
      );
    });
    return true;
  });
  return DecorationSet.create(doc, decorations);
}

export const listMarkersKey = new PluginKey<DecorationSet>('listMarkers');

export const ListMarkers = Extension.create({
  name: 'listMarkers',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: listMarkersKey,
        state: {
          init: (_config, state) => buildMarkerDecorations(state.doc),
          apply: (transaction, value) =>
            transaction.docChanged
              ? buildMarkerDecorations(transaction.doc)
              : value
        },
        props: {
          decorations: state => listMarkersKey.getState(state)
        }
      })
    ];
  }
});
