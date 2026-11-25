import { Fragment, Slice } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { BLOCK_NODES } from './extensions/block-schema';
import {
  currentSerialization,
  replaceMarkdownTransaction
} from './extensions/markdown-sync';
import { isSpacerNode, loadBlockDocument } from './markdown/block-document';
import type { SerializedBlocks } from './markdown/block-source-map';
import {
  inlineAtomMarkdown,
  renderBlockMarkdown
} from './markdown/block-markdown-renderer';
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

/** A private-use character no note can hold: marks a position in a render. */
const SENTINEL = '\uE000';

/**
 * Offset in `source` (any line endings) of the `lfOffset`-th character of
 * its LF form.
 */
function sourceOffsetOf(source: string, lfOffset: number): number {
  let lf = 0;
  let index = 0;
  while (lf < lfOffset && index < source.length) {
    if (source[index] === '\r' && source[index + 1] === '\n') {
      index += 1;
    }
    index += 1;
    lf += 1;
  }
  return index;
}

/**
 * The note's Markdown offset of document position `position`, when it lies
 * in text: the block is rendered with a marker character at that position,
 * and the result must be the block's Markdown plus the marker. `null`
 * elsewhere (inside a table, an image row's gap...).
 */
export function markdownOffsetAt(
  state: EditorState,
  position: number
): number | null {
  const serialized = currentSerialization(state);
  const $position = state.doc.resolve(position);
  if (!serialized || !$position.parent.isTextblock || $position.depth === 0) {
    return null;
  }
  const index = $position.index(0);
  const block = serialized.written.find(entry => entry.position === index);
  if (!block) {
    return isSpacerNode(state.doc.child(index))
      ? spacerOffset(serialized, index)
      : null;
  }
  const written = serialized.markdown.slice(block.from, block.to);
  if (written.includes(SENTINEL)) {
    return null;
  }
  try {
    const marked = state.tr.insert(position, state.schema.text(SENTINEL));
    const rendered = renderBlockMarkdown(marked.doc.child(index));
    const at = rendered.indexOf(SENTINEL);
    if (
      at === -1 ||
      `${rendered.slice(0, at)}${rendered.slice(at + 1)}` !==
        withLineEnding(written, LINE_ENDINGS.lf)
    ) {
      return null;
    }
    return block.from + sourceOffsetOf(written, at);
  } catch {
    return null;
  }
}

/**
 * The Markdown offset of the blank line a spacer (empty paragraph) stands
 * for: spacer `i` after a block is the line after `i + 2` line breaks (the
 * first blank line is the usual separator); before the first block, the
 * line after `i` line breaks.
 */
function spacerOffset(serialized: SerializedBlocks, index: number): number {
  const previous = [...serialized.written]
    .reverse()
    .find(entry => entry.position < index);
  const start = previous ? previous.to : 0;
  let breaks = previous ? index - previous.position + 1 : index;
  let offset = start;
  while (breaks > 0) {
    const next = serialized.markdown.indexOf('\n', offset);
    if (next === -1) {
      return serialized.markdown.length;
    }
    offset = next + 1;
    breaks -= 1;
  }
  return offset;
}

/**
 * The selection as Markdown offsets (the Live editor's selection), when
 * both ends are in text; `null` otherwise.
 */
export function markdownSelection(
  state: EditorState
): { start: number; end: number } | null {
  const { from, to } = state.selection;
  const start = markdownOffsetAt(state, from);
  const end = from === to ? start : markdownOffsetAt(state, to);
  return start === null || end === null ? null : { start, end };
}

const IMAGE_URI = /notacion-image:\/\/[0-9a-fA-F-]+/g;

/**
 * Loads `markdown` (the note with Markdown inserted, e.g. pasted images) as
 * a user edit: only the blocks that changed are replaced. The caret goes
 * after the last inserted image (past its line break, where Live puts it),
 * or to the end of the changed blocks.
 */
export function insertionTransaction(
  state: EditorState,
  markdown: string,
  inserted: string
): Transaction {
  const transaction = replaceMarkdownTransaction(state, markdown);
  const step = transaction.steps[0];
  if (!(step instanceof ReplaceStep)) {
    return transaction.scrollIntoView();
  }
  const from = step.from;
  const to = from + step.slice.size;
  const sources = new Set(inserted.match(IMAGE_URI) ?? []);
  let caret: number | null = null;
  transaction.doc.nodesBetween(from, to, (node, position, parent) => {
    if (
      node.type.name === BLOCK_NODES.image &&
      sources.has(String(node.attrs.src)) &&
      parent
    ) {
      const after = position + node.nodeSize;
      const next = transaction.doc.resolve(after).nodeAfter;
      caret =
        next?.type.name === BLOCK_NODES.hardBreak
          ? after + next.nodeSize
          : after;
    }
    return true;
  });
  const target = transaction.doc.resolve(
    Math.min(caret ?? to, transaction.doc.content.size)
  );
  return transaction
    .setSelection(TextSelection.near(target, caret === null ? -1 : 1))
    .scrollIntoView();
}

/** The caret as a Markdown offset: the end of its top-level block. */
export function markdownCaret(state: EditorState): MarkdownCaret {
  const { selection } = state;
  // A selected block (table, image...): its own block, not the next one.
  const index =
    selection instanceof NodeSelection
      ? selection.$from.index(0)
      : selection.$head.index(0);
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
        ? (node.text ?? inlineAtomMarkdown(node) ?? node.textContent)
        : renderBlockMarkdown(node)
    );
  });
  return blocks.join(slice.content.firstChild?.isInline ? '' : '\n\n');
}

/**
 * Puts `markdown` (one or more blocks) at the caret's top-level block: in
 * place of it when it is an empty line, otherwise after it (Live inserts
 * the `/database` fence on the emptied line at the caret).
 */
export function insertBlocksAtCaret(
  state: EditorState,
  markdown: string
): Transaction {
  const index = state.selection.$from.index(0);
  const nodes = markdownToNodes(markdown.trim(), state.schema);
  let position = 0;
  for (let at = 0; at < index && at < state.doc.childCount; at += 1) {
    position += state.doc.child(at).nodeSize;
  }
  const current = index < state.doc.childCount ? state.doc.child(index) : null;
  const transaction = state.tr;
  if (current && isSpacerNode(current)) {
    transaction.replaceWith(
      position,
      position + current.nodeSize,
      Fragment.fromArray(nodes)
    );
  } else {
    position += current?.nodeSize ?? 0;
    transaction.insert(position, Fragment.fromArray(nodes));
  }
  const end = position + nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  return transaction
    .setSelection(Selection.near(transaction.doc.resolve(end), 1))
    .scrollIntoView();
}
