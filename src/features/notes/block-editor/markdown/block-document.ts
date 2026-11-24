import type { JSONContent } from '@tiptap/core';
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
import { renderBlockMarkdown } from './block-markdown-renderer';
import { LINE_ENDINGS, withLineEnding } from './line-endings';
import { segmentMarkdown } from './markdown-segmenter';
import type { MarkdownBlock, SegmentedMarkdown } from './markdown-segmenter';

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
    const node = schema.nodeFromJSON(json);
    node.check();
    return renderBlockMarkdown(node) === source ? json : null;
  } catch {
    return null;
  }
}

/** Block editor content for a note. Never fails: unknown Markdown stays source. */
export function loadBlockDocument(
  markdown: string,
  schema: Schema
): BlockDocument {
  const segmented = segmentMarkdown(markdown);
  const content: JSONContent[] = [];
  const origins: BlockOrigin[] = [];
  for (const entry of layoutBlocks(segmented)) {
    if (entry.type === LAYOUT_ENTRY_TYPES.spacer) {
      content.push({ type: BLOCK_NODES.paragraph });
      origins.push(BLOCK_ORIGINS.spacer);
      continue;
    }
    // The editor works with LF; written blocks get the note's line ending.
    const source = withLineEnding(entry.block.source, LINE_ENDINGS.lf);
    const native = exactNativeNode(entry.block, source, schema);
    content.push(native ?? fallbackNode(source));
    origins.push(native ? BLOCK_ORIGINS.native : BLOCK_ORIGINS.fallback);
  }
  return { segmented, content, origins };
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
): BlockSourceMap<ProseMirrorNode> {
  return createBlockSourceMap(segmented, topLevelNodes(doc));
}

/** Writes `doc` back as Markdown, reusing the source of untouched blocks. */
export function serializeBlockDocument(
  doc: ProseMirrorNode,
  sourceMap: BlockSourceMap<ProseMirrorNode>
): SerializedBlocks {
  return serializeBlocksDetailed(
    topLevelNodes(doc),
    sourceMap,
    BLOCK_SERIALIZE_OPTIONS
  );
}

/** A note loaded as a ProseMirror document with its source map. */
export interface LoadedBlockDocument extends BlockDocument {
  doc: ProseMirrorNode;
  sourceMap: BlockSourceMap<ProseMirrorNode>;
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
