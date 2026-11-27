import type { JSONContent } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { BLOCK_NODES } from '../extensions/block-schema';
import {
  LAYOUT_ENTRY_TYPES,
  createBlockSourceMap,
  layoutBlocks,
  serializeBlocksDetailed
} from './block-source-map';
import type {
  BlockSourceMap,
  SerializeBlocksOptions,
  SerializedBlocks
} from './block-source-map';
import { parseNativeBlock } from './block-markdown-parser';
import {
  renderBlockMarkdown,
  tableCellMarkdown,
  writtenTableModel
} from './block-markdown-renderer';
import { writeColumns } from './columns-markdown';
import type { ColumnsOrigin } from './columns-markdown';
import { LINE_ENDINGS, withLineEnding } from './line-endings';
import { BLOCK_KINDS, segmentMarkdown } from './markdown-segmenter';
import type {
  MarkdownBlock,
  MarkdownColumn,
  SegmentedMarkdown
} from './markdown-segmenter';

/**
 * A note as block editor content, and back. Every source block becomes one
 * top-level node: a native node when the block editor can hold it and
 * writing that node reproduces the block's source exactly, otherwise a
 * `markdownSource` block holding the source text. Blank lines beyond the
 * usual separator are empty paragraphs ("spacers", `block-source-map.ts`).
 */

export const BLOCK_ORIGINS = {
  native: 'native',
  fallback: 'fallback',
  spacer: 'spacer'
} as const;

export type BlockOrigin = (typeof BLOCK_ORIGINS)[keyof typeof BLOCK_ORIGINS];

export interface BlockDocument {
  segmented: SegmentedMarkdown;
  /** Top-level nodes, one per `layoutBlocks` entry, in order. */
  content: JSONContent[];
  /** How each entry of `content` was made. */
  origins: BlockOrigin[];
}

function fallbackNode(source: string): JSONContent {
  return source === ''
    ? { type: BLOCK_NODES.markdownSource }
    : {
        type: BLOCK_NODES.markdownSource,
        content: [{ type: BLOCK_NODES.text, text: source }]
      };
}

/**
 * `table` with every cell whose content does not write back as the cell was
 * written turned into that text, literally (a cell holds what it can; the
 * rest stays as typed): so an untouched table is written back as is, and a
 * regenerated one keeps every other cell's Markdown.
 */
function withLiteralCells(table: ProseMirrorNode): ProseMirrorNode {
  const written = writtenTableModel(String(table.attrs.markdown ?? ''));
  if (!written) {
    return table;
  }
  const { schema } = table.type;
  let isChanged = false;
  const rows: ProseMirrorNode[] = [];
  table.forEach((row, _offset, rowIndex) => {
    const source = rowIndex === 0 ? written.header : written.rows[rowIndex - 1];
    const cells: ProseMirrorNode[] = [];
    row.forEach((cell, _cellOffset, column) => {
      const text = source?.[column] ?? '';
      if (tableCellMarkdown(cell) === text) {
        cells.push(cell);
        return;
      }
      isChanged = true;
      cells.push(
        cell.type.create(
          { ...cell.attrs, markOrder: null },
          text === '' ? null : schema.text(text)
        )
      );
    });
    rows.push(row.copy(Fragment.fromArray(cells)));
  });
  return isChanged ? table.copy(Fragment.fromArray(rows)) : table;
}

/** `node` with the cells of every table in it made literal where needed. */
function withLiteralTableCells(node: ProseMirrorNode): ProseMirrorNode {
  if (node.type.name === BLOCK_NODES.table) {
    return withLiteralCells(node);
  }
  if (node.isTextblock || node.isLeaf) {
    return node;
  }
  let isChanged = false;
  const children: ProseMirrorNode[] = [];
  node.forEach(child => {
    const next = withLiteralTableCells(child);
    isChanged ||= next !== child;
    children.push(next);
  });
  return isChanged ? node.copy(Fragment.fromArray(children)) : node;
}

/** A native node built with `schema` that writes back as `source`, if any. */
function exactNativeNode(
  block: MarkdownBlock,
  source: string,
  schema: Schema
): JSONContent | null {
  const json = parseNativeBlock({ ...block, source });
  if (!json) {
    return null;
  }
  try {
    const parsed = schema.nodeFromJSON(json);
    parsed.check();
    const node = withLiteralTableCells(parsed);
    if (renderBlockMarkdown(node) !== source) {
      return null;
    }
    return node === parsed ? json : node.toJSON();
  } catch {
    return null;
  }
}

/** The nodes of `segmented`'s blocks and blank lines, in order. */
function blockNodes(
  segmented: SegmentedMarkdown,
  schema: Schema
): { content: JSONContent[]; origins: BlockOrigin[] } {
  const content: JSONContent[] = [];
  const origins: BlockOrigin[] = [];
  for (const entry of layoutBlocks(segmented)) {
    if (entry.type === LAYOUT_ENTRY_TYPES.spacer) {
      content.push({ type: BLOCK_NODES.paragraph });
      origins.push(BLOCK_ORIGINS.spacer);
      continue;
    }
    if (entry.block.kind === BLOCK_KINDS.columns && entry.block.columns) {
      content.push({
        type: BLOCK_NODES.columns,
        content: entry.block.columns.columns.map(column =>
          columnNode(column, schema)
        )
      });
      origins.push(BLOCK_ORIGINS.native);
      continue;
    }
    // The editor works with LF; written blocks get the note's line ending.
    const source = withLineEnding(entry.block.source, LINE_ENDINGS.lf);
    const native = exactNativeNode(entry.block, source, schema);
    content.push(native ?? fallbackNode(source));
    origins.push(native ? BLOCK_ORIGINS.native : BLOCK_ORIGINS.fallback);
  }
  return { content, origins };
}

/** A column of a layout: its blocks, loaded like a note of their own. */
function columnNode(column: MarkdownColumn, schema: Schema): JSONContent {
  return {
    type: BLOCK_NODES.column,
    attrs: { width: column.width },
    content: blockNodes(column.segmented, schema).content
  };
}

/** Block editor content for a note. Never fails: unknown Markdown stays source. */
export function loadBlockDocument(
  markdown: string,
  schema: Schema
): BlockDocument {
  const segmented = segmentMarkdown(markdown);
  return { segmented, ...blockNodes(segmented, schema) };
}

/** Whether `node` is a blank-line spacer (an empty paragraph). */
export function isSpacerNode(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.paragraph && node.childCount === 0;
}

export const BLOCK_SERIALIZE_OPTIONS: SerializeBlocksOptions<ProseMirrorNode> =
  {
    isSpacer: isSpacerNode,
    renderBlock: renderBlockMarkdown,
    isSameBlock: (node, original) => node.eq(original)
  };

/**
 * The source map of a loaded note: its top-level blocks by identity, the
 * column layouts as written (each column's blocks by identity), and the
 * source of every block created from the note, wherever it is now.
 */
export interface DocumentSourceMap extends BlockSourceMap<ProseMirrorNode> {
  /** Column layouts as loaded, by block index. */
  readonly layouts: ReadonlyMap<number, ColumnsOrigin>;
}

/** The top-level nodes of `doc`, in order. */
export function topLevelNodes(doc: ProseMirrorNode): ProseMirrorNode[] {
  const nodes: ProseMirrorNode[] = [];
  doc.forEach(node => {
    nodes.push(node);
  });
  return nodes;
}

/**
 * Remembers which top-level node of `doc` (just loaded from `segmented`)
 * came from which source block. Throws when `doc` does not have one node
 * per layout entry.
 */
export function createDocumentSourceMap(
  segmented: SegmentedMarkdown,
  doc: ProseMirrorNode
): DocumentSourceMap {
  const top = createBlockSourceMap(segmented, topLevelNodes(doc));
  const sources = new Map<ProseMirrorNode, string>();
  // A node object registered with two different sources is not reused.
  const ambiguous = new Set<ProseMirrorNode>();
  const remember = (node: ProseMirrorNode, source: string) => {
    const known = sources.get(node);
    if (known !== undefined && known !== source) {
      ambiguous.add(node);
    }
    sources.set(node, source);
  };
  const layouts = new Map<number, ColumnsOrigin>();
  segmented.blocks.forEach((block, index) => {
    const node = top.originals[index];
    remember(node, block.source);
    if (!block.columns || node.type.name !== BLOCK_NODES.columns) {
      return;
    }
    const nodes = topLevelNodes(node);
    if (nodes.length !== block.columns.columns.length) {
      throw new RangeError(
        `Expected ${block.columns.columns.length} columns, got ${nodes.length}.`
      );
    }
    const bodies = block.columns.columns.map((column, at) => {
      const map = createBlockSourceMap(
        column.segmented,
        topLevelNodes(nodes[at])
      );
      column.segmented.blocks.forEach((child, childIndex) => {
        remember(map.originals[childIndex], child.source);
      });
      return map;
    });
    layouts.set(index, { columns: block.columns, nodes, bodies });
  });
  return {
    ...top,
    layouts,
    sourceOf: node => (ambiguous.has(node) ? undefined : sources.get(node))
  };
}

/**
 * The loaded layout an edited layout node comes from, when its place in the
 * note does not tell (a block moved in or out changed the run of blocks):
 * the one sharing a column, or a column's block, with it.
 */
function originOf(
  layout: ProseMirrorNode,
  layouts: ReadonlyMap<number, ColumnsOrigin> | undefined
): ColumnsOrigin | undefined {
  const columns = topLevelNodes(layout);
  for (const origin of layouts?.values() ?? []) {
    const isShared = columns.some(
      column =>
        origin.nodes.includes(column) ||
        topLevelNodes(column).some(child =>
          origin.bodies.some(body => body.indexOf(child) !== undefined)
        )
    );
    if (isShared) {
      return origin;
    }
  }
  return undefined;
}

/** The serialize options of a loaded note: column layouts are written from their parts. */
function documentOptions(
  sourceMap: BlockSourceMap<ProseMirrorNode> & {
    layouts?: ReadonlyMap<number, ColumnsOrigin>;
  }
): SerializeBlocksOptions<ProseMirrorNode> {
  const { lineEnding } = sourceMap.segmented;
  const { layouts } = sourceMap;
  return {
    ...BLOCK_SERIALIZE_OPTIONS,
    renderComposite: (node, index) =>
      node.type.name === BLOCK_NODES.columns
        ? writeColumns(
            node,
            (index === undefined ? undefined : layouts?.get(index)) ??
              originOf(node, layouts),
            {
              lineEnding,
              renderBlock: renderBlockMarkdown,
              sourceOf: sourceMap.sourceOf
            }
          )
        : undefined
  };
}

/** Writes `doc` back as Markdown, reusing the source of untouched blocks. */
export function serializeBlockDocument(
  doc: ProseMirrorNode,
  sourceMap: BlockSourceMap<ProseMirrorNode>
): SerializedBlocks {
  return serializeBlocksDetailed(
    topLevelNodes(doc),
    sourceMap,
    documentOptions(sourceMap)
  );
}

/** A note loaded as a ProseMirror document with its source map. */
export interface LoadedBlockDocument extends BlockDocument {
  doc: ProseMirrorNode;
  sourceMap: DocumentSourceMap;
}

/** `loadBlockDocument` as a document of `schema`, with its source map. */
export function createBlockDocument(
  markdown: string,
  schema: Schema
): LoadedBlockDocument {
  const loaded = loadBlockDocument(markdown, schema);
  const doc = schema.nodeFromJSON({
    type: BLOCK_NODES.doc,
    content: loaded.content
  });
  doc.check();
  return {
    ...loaded,
    doc,
    sourceMap: createDocumentSourceMap(loaded.segmented, doc)
  };
}

/**
 * The round-trip guard: whether the note, loaded into the block editor and
 * written back untouched, gives exactly `markdown`. When it does not (or
 * loading fails), the note must open in the CodeMirror Live editor.
 */
export function isBlockEditorSafe(markdown: string, schema: Schema): boolean {
  try {
    const { doc, sourceMap } = createBlockDocument(markdown, schema);
    return serializeBlockDocument(doc, sourceMap).markdown === markdown;
  } catch {
    return false;
  }
}
