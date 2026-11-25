import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { BLOCK_NODES } from '../extensions/block-schema';
import { emptySourceMap, serializeBlocksDetailed } from './block-source-map';
import type {
  BlockSourceMap,
  CompositeBlock,
  WrittenBlock
} from './block-source-map';
import {
  COLUMNS_MARKDOWN,
  columnOpenerLine,
  protectColumnText
} from './column-layout';
import { LINE_ENDINGS } from './line-endings';
import type { LineEnding } from './line-endings';
import type { MarkdownColumns } from './markdown-segmenter';

/**
 * Writes a column layout node back as Markdown. A layout loaded from the
 * note keeps every part it was written with: its fences and the blank lines
 * between them, and each column's blocks against the column's own source
 * map (an untouched block is written byte for byte, an edited one alone is
 * rendered again). A block moved into a column from elsewhere keeps its
 * Markdown (`sourceOf`). New layouts and columns are written in the
 * canonical form (`:::: columns`, `::: column`, `:::`, `::::`).
 */

/** A layout as it was loaded: what `writeColumns` reuses. */
export interface ColumnsOrigin {
  /** The layout's parts as written. */
  columns: MarkdownColumns;
  /** The column nodes created at load, by column index. */
  nodes: ReadonlyArray<ProseMirrorNode>;
  /** The source map of each column's blocks. */
  bodies: ReadonlyArray<BlockSourceMap<ProseMirrorNode>>;
}

export interface WriteColumnsOptions {
  /** The note's line ending, for every part written anew. */
  lineEnding: LineEnding;
  /** Markdown (LF) of a block written anew. */
  renderBlock: (node: ProseMirrorNode) => string;
  /** The Markdown of a block moved here from elsewhere in the note. */
  sourceOf?: (node: ProseMirrorNode) => string | undefined;
}

function childrenOf(node: ProseMirrorNode): ProseMirrorNode[] {
  const children: ProseMirrorNode[] = [];
  node.forEach(child => {
    children.push(child);
  });
  return children;
}

function isSpacer(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.paragraph && node.childCount === 0;
}

function widthOf(column: ProseMirrorNode): string | null {
  const width: unknown = column.attrs.width;
  return typeof width === 'string' ? width : null;
}

function shifted(
  blocks: ReadonlyArray<WrittenBlock>,
  delta: number
): WrittenBlock[] {
  return blocks.map(block => ({
    ...block,
    from: block.from + delta,
    to: block.to + delta
  }));
}

/**
 * The original column each column of `layout` stands in for: itself when
 * untouched, otherwise the next original column after the previous one
 * when that column is gone (an edited column), else none (a new column).
 */
function columnSlots(
  columns: ReadonlyArray<ProseMirrorNode>,
  origin: ColumnsOrigin | undefined
): Array<number | undefined> {
  if (!origin) {
    return columns.map(() => undefined);
  }
  const originalIndex = new Map<ProseMirrorNode, number>();
  origin.nodes.forEach((node, index) => originalIndex.set(node, index));
  const present = new Set(columns.filter(column => originalIndex.has(column)));
  let previous = -1;
  return columns.map(column => {
    const own = originalIndex.get(column);
    if (own !== undefined) {
      previous = own;
      return own;
    }
    const candidate = previous + 1;
    if (
      candidate < origin.nodes.length &&
      !present.has(origin.nodes[candidate])
    ) {
      previous = candidate;
      return candidate;
    }
    return undefined;
  });
}

/** The column's blocks as Markdown, and where each one landed. */
function writeBody(
  column: ProseMirrorNode,
  map: BlockSourceMap<ProseMirrorNode>,
  options: WriteColumnsOptions
): { text: string; written: ReadonlyArray<WrittenBlock> } {
  const body = serializeBlocksDetailed(childrenOf(column), map, {
    isSpacer,
    renderBlock: node => protectColumnText(options.renderBlock(node)),
    isSameBlock: (node, original) => node.eq(original)
  });
  const text =
    body.markdown !== '' && !body.markdown.endsWith('\n')
      ? `${body.markdown}${options.lineEnding}`
      : body.markdown;
  return { text, written: body.written };
}

/** The Markdown of a layout node (see the module comment). */
export function writeColumns(
  layout: ProseMirrorNode,
  origin: ColumnsOrigin | undefined,
  options: WriteColumnsOptions
): CompositeBlock {
  const { lineEnding, sourceOf } = options;
  const columns = childrenOf(layout);
  const slots = columnSlots(columns, origin);
  const parts: string[] = [];
  let length = 0;
  const push = (text: string) => {
    parts.push(text);
    length += text.length;
  };
  const children: WrittenBlock[][] = [];
  push(origin?.columns.opener ?? COLUMNS_MARKDOWN.opener);
  columns.forEach((column, index) => {
    const slot = slots[index];
    const prior = index === 0 ? -1 : slots[index - 1];
    const original =
      origin && slot !== undefined ? origin.columns.columns[slot] : undefined;
    push(
      origin && slot !== undefined && prior !== undefined && slot === prior + 1
        ? origin.columns.gaps[slot]
        : lineEnding
    );
    const width = widthOf(column);
    push(
      original && original.width === width
        ? original.head
        : `${columnOpenerLine(width)}${lineEnding}`
    );
    const ownMap =
      origin && slot !== undefined ? origin.bodies[slot] : undefined;
    const map: BlockSourceMap<ProseMirrorNode> = ownMap
      ? { ...ownMap, ...(sourceOf ? { sourceOf } : {}) }
      : emptySourceMap(lineEnding, sourceOf);
    const body = writeBody(column, map, options);
    children.push(shifted(body.written, length));
    push(body.text);
    push(original?.closer ?? COLUMNS_MARKDOWN.columnCloser);
  });
  const last = slots[slots.length - 1];
  push(
    origin && last !== undefined && last === origin.columns.columns.length - 1
      ? origin.columns.gaps[origin.columns.columns.length]
      : lineEnding
  );
  push(origin?.columns.closer ?? COLUMNS_MARKDOWN.closer);
  return { text: parts.join(''), children };
}

/** A column's blocks as Markdown (LF), as when copied on their own. */
export function writeColumnBlocks(
  column: ProseMirrorNode,
  renderBlock: (node: ProseMirrorNode) => string
): string {
  return serializeBlocksDetailed(
    childrenOf(column),
    emptySourceMap(LINE_ENDINGS.lf),
    { isSpacer, renderBlock }
  ).markdown;
}
