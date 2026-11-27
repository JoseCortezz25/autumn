import {
  LAYOUT_ENTRY_TYPES,
  createBlockSourceMap,
  layoutBlocks,
  serializeBlocks
} from './block-source-map';
import type {
  BlockSourceMap,
  SerializeBlocksOptions
} from './block-source-map';
import { segmentMarkdown } from './markdown-segmenter';
import type { SegmentedMarkdown } from './markdown-segmenter';

/**
 * Test support: a minimal stand-in for editor nodes. Like ProseMirror nodes
 * they are immutable objects, so an "edit" replaces the object; `markdown`
 * is what a perfect renderer would write for the node.
 */
export interface PlainBlockNode {
  readonly isSpacer: boolean;
  readonly markdown: string;
}

export function plainBlock(markdown: string): PlainBlockNode {
  return { isSpacer: false, markdown };
}

export function plainSpacer(): PlainBlockNode {
  return { isSpacer: true, markdown: '' };
}

export interface LoadedNote {
  segmented: SegmentedMarkdown;
  nodes: PlainBlockNode[];
  sourceMap: BlockSourceMap<PlainBlockNode>;
  /** Position in `nodes` of each source block. */
  blockPositions: number[];
}

/** Loads `source` the way the block editor does: one node per layout entry. */
export function loadNote(source: string): LoadedNote {
  const segmented = segmentMarkdown(source);
  const layout = layoutBlocks(segmented);
  const nodes = layout.map(entry =>
    entry.type === LAYOUT_ENTRY_TYPES.block
      ? plainBlock(entry.block.source)
      : plainSpacer()
  );
  const blockPositions: number[] = [];
  layout.forEach((entry, position) => {
    if (entry.type === LAYOUT_ENTRY_TYPES.block) {
      blockPositions.push(position);
    }
  });
  return {
    segmented,
    nodes,
    sourceMap: createBlockSourceMap(segmented, nodes),
    blockPositions
  };
}

export interface PlainSerializer {
  options: SerializeBlocksOptions<PlainBlockNode>;
  /** Every node `renderBlock` was called with, in call order. */
  rendered: PlainBlockNode[];
}

/** Serializer options that record which nodes had to be rendered. */
export function plainSerializer(
  config: { isSameBlockEnabled?: boolean } = {}
): PlainSerializer {
  const rendered: PlainBlockNode[] = [];
  return {
    rendered,
    options: {
      isSpacer: node => node.isSpacer,
      renderBlock: node => {
        rendered.push(node);
        return node.markdown;
      },
      isSameBlock:
        config.isSameBlockEnabled === false
          ? undefined
          : (node, original) => node.markdown === original.markdown
    }
  };
}

/** Serializes `nodes` against the source map of `note`. */
export function writeNote(
  note: LoadedNote,
  nodes: ReadonlyArray<PlainBlockNode>,
  serializer: PlainSerializer = plainSerializer()
): string {
  return serializeBlocks(nodes, note.sourceMap, serializer.options);
}

/** Copies of every node (new identities, same content). */
export function recreateNodes(
  nodes: ReadonlyArray<PlainBlockNode>
): PlainBlockNode[] {
  return nodes.map(node => ({ ...node }));
}
