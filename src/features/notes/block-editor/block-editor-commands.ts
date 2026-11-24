import { Fragment, Slice } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { currentSerialization } from './extensions/markdown-sync';
import { loadBlockDocument } from './markdown/block-document';
import { renderBlockMarkdown } from './markdown/block-markdown-renderer';
import { LINE_ENDINGS, withLineEnding } from './markdown/line-endings';

/**
 * Block editor operations the note workspace needs in Markdown terms:
 * where the caret is in the note's Markdown, inserting Markdown as blocks,
 * and Markdown on the clipboard.
 */

export interface MarkdownCaret {
  /**
   * Offset in the note's Markdown just after the block holding the caret
   * (Markdown inserted there becomes blocks of its own).
   */
  offset: number;
  /** Index of the top-level node holding the caret. */
  index: number;
}

/** The caret as a Markdown offset: the end of its top-level block. */
export function markdownCaret(state: EditorState): MarkdownCaret {
  const index = state.selection.$head.index(0);
  const written = currentSerialization(state)?.written ?? [];
  let offset = 0;
  for (const block of written) {
    if (block.position > index) {
      break;
    }
    offset = block.to;
  }
  return { offset, index };
}

/** Top-level nodes for Markdown text (blank lines become spacers). */
export function markdownToNodes(
  markdown: string,
  schema: Schema
): ProseMirrorNode[] {
  const text = withLineEnding(markdown, LINE_ENDINGS.lf);
  return loadBlockDocument(text, schema).content.map(json =>
    schema.nodeFromJSON(json)
  );
}

/**
 * Inserts `markdown` as new blocks after the top-level node `index` and
 * puts the caret at the end of the last one.
 */
export function insertMarkdownBlocks(
  state: EditorState,
  markdown: string,
  index: number
): Transaction {
  const nodes = markdownToNodes(markdown.trim(), state.schema);
  let position = 0;
  for (let at = 0; at <= index && at < state.doc.childCount; at += 1) {
    position += state.doc.child(at).nodeSize;
  }
  const transaction = state.tr.insert(position, Fragment.fromArray(nodes));
  const end = position + nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  return transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(end), -1))
    .scrollIntoView();
}

/** Pasted plain text, read as Markdown (as the Live editor shows it). */
export function markdownSlice(text: string, schema: Schema): Slice {
  return Slice.maxOpen(Fragment.fromArray(markdownToNodes(text, schema)));
}

/** Copied content as Markdown, for the plain-text clipboard. */
export function sliceMarkdown(slice: Slice): string {
  const blocks: string[] = [];
  slice.content.forEach(node => {
    blocks.push(
      node.isInline
        ? (node.text ?? node.textContent)
        : renderBlockMarkdown(node)
    );
  });
  return blocks.join(slice.content.firstChild?.isInline ? '' : '\n\n');
}
