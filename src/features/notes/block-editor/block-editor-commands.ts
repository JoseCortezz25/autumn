import { Fragment, Slice } from '@tiptap/pm/model';
import type {
  Node as ProseMirrorNode,
  ResolvedPos,
  Schema
} from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { BLOCK_NODES } from './extensions/block-schema';
import { isTableCellNode } from './extensions/table-node';
import {
  currentSerialization,
  replaceMarkdownTransaction
} from './extensions/markdown-sync';
import { isSpacerNode, loadBlockDocument } from './markdown/block-document';
import type {
  SerializedBlocks,
  WrittenBlock
} from './markdown/block-source-map';
import { renderBlockMarkdown } from './markdown/block-markdown-renderer';
import { parseTableCellContent } from './markdown/block-markdown-parser';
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
  /**
   * Document position just after the block holding the caret (a top-level
   * block, or a block in a column): where `insertMarkdownBlocks` puts
   * blocks.
   */
  insertAt: number;
}

/** The block holding `$position`: a block in a column, else its top-level block. */
interface CaretBlock {
  node: ProseMirrorNode;
  /** Position before the block. */
  position: number;
  /** Index of the top-level node holding it. */
  index: number;
  /** For a block in a column: column index and block index in the column. */
  inColumn: { column: number; child: number } | null;
}

function caretBlockOf(
  doc: ProseMirrorNode,
  $position: ResolvedPos,
  isSelectedNode: boolean
): CaretBlock | null {
  const index = $position.index(0);
  if (index >= doc.childCount) {
    return null;
  }
  const top = doc.child(index);
  const inLayout = top.type.name === BLOCK_NODES.columns;
  // A selected block sits right after `$position`, in its parent.
  const isSelectedInColumn = isSelectedNode && $position.depth === 2;
  if (inLayout && ($position.depth >= 3 || isSelectedInColumn)) {
    const position = isSelectedInColumn ? $position.pos : $position.before(3);
    const node = doc.nodeAt(position);
    return node
      ? {
          node,
          position,
          index,
          inColumn: { column: $position.index(1), child: $position.index(2) }
        }
      : null;
  }
  let position = 0;
  for (let at = 0; at < index; at += 1) {
    position += doc.child(at).nodeSize;
  }
  return { node: top, position, index, inColumn: null };
}

/** Where block `block` was written, from the note's serialization. */
function writtenOf(
  serialized: SerializedBlocks,
  block: CaretBlock
): WrittenBlock | undefined {
  const top = serialized.written.find(entry => entry.position === block.index);
  if (!block.inColumn) {
    return top;
  }
  return top?.children?.[block.inColumn.column]?.find(
    entry => entry.position === block.inColumn?.child
  );
}

/** Top-level nodes for `nodes` inside a column: layouts give their blocks (layouts never nest). */
export function withoutLayouts(
  nodes: ReadonlyArray<ProseMirrorNode>
): ProseMirrorNode[] {
  return nodes.flatMap(node => {
    if (node.type.name !== BLOCK_NODES.columns) {
      return [node];
    }
    const blocks: ProseMirrorNode[] = [];
    node.forEach(column => {
      column.forEach(block => {
        blocks.push(block);
      });
    });
    return blocks;
  });
}

/** Whether `$position` is inside a column. */
export function isInColumnAt($position: ResolvedPos): boolean {
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if ($position.node(depth).type.name === BLOCK_NODES.column) {
      return true;
    }
  }
  return false;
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
 * elsewhere (an image row's gap...) and inside a table cell (Markdown
 * inserted there would break the table: it goes after the table).
 */
export function markdownOffsetAt(
  state: EditorState,
  position: number
): number | null {
  const serialized = currentSerialization(state);
  const $position = state.doc.resolve(position);
  if (
    !serialized ||
    !$position.parent.isTextblock ||
    $position.depth === 0 ||
    isTableCellNode($position.parent)
  ) {
    return null;
  }
  const caretBlock = caretBlockOf(state.doc, $position, false);
  if (!caretBlock) {
    return null;
  }
  const { index } = caretBlock;
  const block = writtenOf(serialized, caretBlock);
  if (!block) {
    return isSpacerNode(caretBlock.node) && !caretBlock.inColumn
      ? spacerOffset(serialized, index)
      : null;
  }
  const written = serialized.markdown.slice(block.from, block.to);
  if (written.includes(SENTINEL)) {
    return null;
  }
  try {
    const marked = state.tr.insert(position, state.schema.text(SENTINEL));
    const markedNode = marked.doc.nodeAt(caretBlock.position);
    if (!markedNode) {
      return null;
    }
    const rendered = renderBlockMarkdown(markedNode);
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

/** The caret as a Markdown offset: the end of its block (top-level, or in a column). */
export function markdownCaret(state: EditorState): MarkdownCaret {
  const { selection, doc } = state;
  // A selected block (table, image...): its own block, not the next one.
  const isSelectedNode = selection instanceof NodeSelection;
  const $position = isSelectedNode ? selection.$from : selection.$head;
  const index = $position.index(0);
  const serialized = currentSerialization(state);
  const written = serialized?.written ?? [];
  const caretBlock = caretBlockOf(doc, $position, isSelectedNode);
  const place = caretBlock?.inColumn ?? null;
  if (caretBlock && place) {
    // The end of the column's last written block up to the caret's (else
    // the layout's end); blocks go right after the caret's block.
    const top = written.find(entry => entry.position === index);
    let offset = top?.to ?? 0;
    for (const block of top?.children?.[place.column] ?? []) {
      if (block.position > place.child) {
        break;
      }
      offset = block.to;
    }
    return {
      offset,
      index,
      insertAt: caretBlock.position + caretBlock.node.nodeSize
    };
  }
  let offset = 0;
  for (const block of written) {
    if (block.position > index) {
      break;
    }
    offset = block.to;
  }
  let insertAt = 0;
  for (let at = 0; at <= index && at < doc.childCount; at += 1) {
    insertAt += doc.child(at).nodeSize;
  }
  return { offset, index, insertAt };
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
 * Inserts `markdown` as new blocks at document position `position` (after
 * a top-level block, or after a block in a column) and puts the caret at
 * the end of the last one.
 */
export function insertMarkdownBlocks(
  state: EditorState,
  markdown: string,
  position: number
): Transaction {
  const read = markdownToNodes(markdown.trim(), state.schema);
  const nodes = isInColumnAt(
    state.doc.resolve(Math.min(position, state.doc.content.size))
  )
    ? withoutLayouts(read)
    : read;
  const transaction = state.tr.insert(position, Fragment.fromArray(nodes));
  const end = position + nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  return transaction
    .setSelection(TextSelection.near(transaction.doc.resolve(end), -1))
    .scrollIntoView();
}

/**
 * Pasted plain text, read as Markdown (as the Live editor shows it). Into a
 * column (`isInColumn`), a column layout gives its blocks: layouts never
 * nest.
 */
export function markdownSlice(
  text: string,
  schema: Schema,
  isInColumn = false
): Slice {
  const nodes = markdownToNodes(text, schema);
  return Slice.maxOpen(
    Fragment.fromArray(isInColumn ? withoutLayouts(nodes) : nodes)
  );
}

/**
 * The copied content without the wrappers (lists, list items, quotes,
 * columns, tables) the copy is open into at both ends: text selected
 * inside one block (part of a nested list item) is copied as that block,
 * not as `- - text`, which pasting cannot read back.
 */
function innerSlice(slice: Slice): Slice {
  let current = slice;
  while (current.openStart > 0 && current.openEnd > 0) {
    const only = current.content.firstChild;
    if (current.content.childCount !== 1 || !only || only.isTextblock) {
      break;
    }
    current = new Slice(
      only.content,
      current.openStart - 1,
      current.openEnd - 1
    );
  }
  return current;
}

/**
 * Copied content as Markdown, for the plain-text clipboard: inline content
 * (text copied inside a table cell) as a paragraph writes it, copied table
 * rows one per line, blocks separated by a blank line.
 */
export function sliceMarkdown(copied: Slice): string {
  const slice = innerSlice(copied);
  const first = slice.content.firstChild;
  const paragraph = first?.type.schema.nodes[BLOCK_NODES.paragraph];
  if (first?.isInline && paragraph) {
    return renderBlockMarkdown(paragraph.create(null, slice.content));
  }
  const blocks: string[] = [];
  slice.content.forEach(node => {
    blocks.push(renderBlockMarkdown(node));
  });
  return blocks.join(first?.type.name === BLOCK_NODES.tableRow ? '\n' : '\n\n');
}

/** Inline nodes for one line of text put into a table cell (pasted text). */
export function tableCellNodes(
  text: string,
  schema: Schema
): ProseMirrorNode[] {
  return parseTableCellContent(text).map(json => schema.nodeFromJSON(json));
}

/**
 * Puts `markdown` (one or more blocks) at the caret's block (top-level, or
 * in a column): in place of it when it is an empty line, otherwise after it
 * (Live inserts the `/database` fence on the emptied line at the caret).
 */
/**
 * Whether a text caret fits at the very start of `node`: following first
 * children (into a list, a quote, a table or a layout's first column) leads
 * to a block that holds text, not to an atom block (typing would replace it).
 */
function takesTextCaretAtStart(node: ProseMirrorNode): boolean {
  let current: ProseMirrorNode | null = node;
  while (current) {
    if (current.isTextblock) {
      return true;
    }
    if (current.isAtom) {
      return false;
    }
    current = current.firstChild;
  }
  return false;
}

export function insertBlocksAtCaret(
  state: EditorState,
  markdown: string
): Transaction {
  const { $from } = state.selection;
  const caretBlock = caretBlockOf(
    state.doc,
    $from,
    state.selection instanceof NodeSelection
  );
  const read = markdownToNodes(markdown.trim(), state.schema);
  const nodes = caretBlock?.inColumn ? withoutLayouts(read) : read;
  let position = caretBlock?.position ?? state.doc.content.size;
  const current = caretBlock?.node ?? null;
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
  const last = nodes[nodes.length - 1] as ProseMirrorNode | undefined;
  const after = transaction.doc.resolve(end).nodeAfter;
  // After a block (a database, a meeting, a page) the caret goes to the
  // start of the next block when typing there inserts text: a paragraph, a
  // list, a quote, a table. When nothing follows (end of the note or of the
  // column), or the next block cannot take the caret at its start (a block of
  // the same sort, or a layout whose first column starts with one: the caret
  // would select that block or skip past the layout), an empty line takes the
  // caret instead.
  const needsLine =
    last !== undefined &&
    !last.isTextblock &&
    (after === null || !takesTextCaretAtStart(after));
  if (needsLine) {
    transaction.insert(end, state.schema.nodes[BLOCK_NODES.paragraph].create());
    return transaction
      .setSelection(TextSelection.create(transaction.doc, end + 1))
      .scrollIntoView();
  }
  const $end = transaction.doc.resolve(end);
  return transaction
    .setSelection(
      TextSelection.findFrom($end, 1, true) ?? Selection.near($end, 1)
    )
    .scrollIntoView();
}
