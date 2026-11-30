import { Extension } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import {
  isInColumnAt,
  markdownSlice,
  tableCellNodes
} from '../block-editor-commands';
import { BLOCK_MARKS, LINK_STYLES } from './block-schema';
import { selectedLinkChip } from './link-chip-node';
import { isTableCellNode } from './table-node';

/**
 * Pasting text, as in the Live editor (where every paste is plain text):
 * - the clipboard's plain text is read as Markdown into blocks, also when
 *   it holds rich text (HTML is never used) and without Tiptap's paste
 *   rules (they would turn pasted URLs into links the text does not have);
 * - a URL (`http(s)://`, `mailto:`, `xmpp:`, `www.`) pasted over a
 *   selection inside one block links it (`[text](url)`; `www.` gets
 *   `https://`), CodeMirror's `pasteURLAsLink`; over a selected link chip
 *   it replaces the chip (the pasted URL becomes a chip);
 * - code and Markdown kept as source take the text as is (ProseMirror);
 * - into a table cell, the text goes on one line (line breaks become
 *   spaces), read as the cell's inline Markdown (marks, links, wiki-links);
 * - pasted into a column, a column layout gives its blocks (no nesting).
 * Image files are handled by the editor component before this.
 */

const PASTED_URL = /^(https?:\/\/|mailto:|xmpp:|www\.)\S+$/;

function pasteText(view: EditorView, event: ClipboardEvent): boolean {
  const text = event.clipboardData?.getData('text/plain') ?? '';
  const { selection } = view.state;
  if (text === '' || selection.$from.parent.type.spec.code) {
    return false;
  }
  const url = text.trim();
  const link = view.state.schema.marks[BLOCK_MARKS.link];
  if (
    link &&
    PASTED_URL.test(url) &&
    !selection.empty &&
    !selectedLinkChip(view.state) &&
    selection.$from.sameParent(selection.$to) &&
    selection.$from.parent.type.allowsMarkType(link)
  ) {
    const href = url.startsWith('www.') ? `https://${url}` : url;
    view.dispatch(
      view.state.tr.addMark(
        selection.from,
        selection.to,
        link.create({ href, markdownStyle: LINK_STYLES.inline })
      )
    );
    return true;
  }
  if (
    isTableCellNode(selection.$from.parent) &&
    isTableCellNode(selection.$to.parent)
  ) {
    const line = text.replace(/\s*[\r\n]+\s*/g, ' ');
    const nodes = tableCellNodes(line, view.state.schema);
    view.dispatch(
      view.state.tr
        .replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
        .scrollIntoView()
    );
    return true;
  }
  view.dispatch(
    view.state.tr
      .replaceSelection(
        markdownSlice(text, view.state.schema, isInColumnAt(selection.$from))
      )
      .scrollIntoView()
  );
  return true;
}

export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          handlePaste: (view, event) => pasteText(view, event)
        }
      })
    ];
  }
});
