import { Extension } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  createDocumentSourceMap,
  isSpacerNode,
  loadBlockDocument,
  serializeBlockDocument,
  topLevelNodes
} from '../markdown/block-document';
import type {
  BlockSourceMap,
  SerializedBlocks,
  WrittenBlock
} from '../markdown/block-source-map';
import { BLOCK_NODES } from './block-schema';
import { countLineBreaks } from '../markdown/line-endings';
import type { SegmentedMarkdown } from '../markdown/markdown-segmenter';

/**
 * Keeps the editor document and the note's Markdown in step:
 * - the plugin state holds the source map of the loaded note and the
 *   Markdown of the current document, written again after every document
 *   change (only edited blocks are rendered, `block-source-map.ts`);
 * - `replaceMarkdown` loads Markdown into the editor (note switch, external
 *   reload, conflict reload) and rebuilds the source map;
 * - decorations mark blank-line spacers and blocks written right after the
 *   previous one (no blank line), so the editor spaces blocks like the Live
 *   editor shows the source.
 */

export interface MarkdownSyncState {
  sourceMap: BlockSourceMap<ProseMirrorNode> | null;
  /** Markdown of the current document; `null` when it could not be written. */
  serialized: SerializedBlocks | null;
  decorations: DecorationSet;
}

export const markdownSyncKey = new PluginKey<MarkdownSyncState>('markdownSync');

interface MarkdownSyncMeta {
  segmented: SegmentedMarkdown;
}

export interface MarkdownSyncOptions {
  /** The note loaded as the editor's initial content. */
  initial: SegmentedMarkdown | null;
}

const SPACER_CLASS = 'block-editor__spacer';
const TIGHT_CLASS = 'block-editor__tight';

/** The children of a container and where each one starts. */
function placedChildren(
  container: ProseMirrorNode,
  contentStart: number
): Array<{ node: ProseMirrorNode; start: number }> {
  const placed: Array<{ node: ProseMirrorNode; start: number }> = [];
  let offset = contentStart;
  container.forEach(node => {
    placed.push({ node, start: offset });
    offset += node.nodeSize;
  });
  return placed;
}

/**
 * Spacer and tight-block classes for the blocks of one container (the
 * document, or a column): `written` lists where its blocks are in the
 * Markdown.
 */
function spacingDecorations(
  placed: ReadonlyArray<{ node: ProseMirrorNode; start: number }>,
  written: ReadonlyArray<WrittenBlock>,
  markdown: string,
  into: Decoration[]
): void {
  for (const { node, start } of placed) {
    if (isSpacerNode(node)) {
      into.push(
        Decoration.node(start, start + node.nodeSize, { class: SPACER_CLASS })
      );
    }
  }
  written.forEach((block, index) => {
    const previous = written[index - 1];
    const target = placed[block.position];
    if (
      target &&
      previous &&
      previous.position === block.position - 1 &&
      countLineBreaks(markdown.slice(previous.to, block.from)) === 1
    ) {
      into.push(
        Decoration.node(target.start, target.start + target.node.nodeSize, {
          class: TIGHT_CLASS
        })
      );
    }
  });
}

function decorationsFor(
  doc: ProseMirrorNode,
  serialized: SerializedBlocks | null
): DecorationSet {
  const placed = placedChildren(doc, 0);
  const markdown = serialized?.markdown ?? '';
  const written = serialized?.written ?? [];
  const decorations: Decoration[] = [];
  spacingDecorations(placed, written, markdown, decorations);
  // The blocks of each column are spaced the same way.
  for (const { node, start } of placed) {
    if (node.type.name !== BLOCK_NODES.columns) {
      continue;
    }
    const index = placed.findIndex(entry => entry.start === start);
    const layout = written.find(block => block.position === index);
    placedChildren(node, start + 1).forEach((column, columnIndex) => {
      spacingDecorations(
        placedChildren(column.node, column.start + 1),
        layout?.children?.[columnIndex] ?? [],
        markdown,
        decorations
      );
    });
  }
  return DecorationSet.create(doc, decorations);
}

function stateFor(
  doc: ProseMirrorNode,
  sourceMap: BlockSourceMap<ProseMirrorNode> | null
): MarkdownSyncState {
  let serialized: SerializedBlocks | null = null;
  if (sourceMap) {
    try {
      serialized = serializeBlockDocument(doc, sourceMap);
    } catch {
      serialized = null;
    }
  }
  return {
    sourceMap,
    serialized,
    decorations: decorationsFor(doc, serialized)
  };
}

function mapFor(
  segmented: SegmentedMarkdown,
  doc: ProseMirrorNode
): BlockSourceMap<ProseMirrorNode> | null {
  try {
    return createDocumentSourceMap(segmented, doc);
  } catch {
    return null;
  }
}

export const MarkdownSync = Extension.create<MarkdownSyncOptions>({
  name: 'markdownSync',

  addOptions() {
    return { initial: null };
  },

  addProseMirrorPlugins() {
    const { initial } = this.options;
    return [
      new Plugin<MarkdownSyncState>({
        key: markdownSyncKey,
        state: {
          init: (_config, state) =>
            stateFor(state.doc, initial ? mapFor(initial, state.doc) : null),
          apply: (transaction, value, _oldState, newState) => {
            const meta = transaction.getMeta(markdownSyncKey) as
              MarkdownSyncMeta | undefined;
            if (meta) {
              return stateFor(
                newState.doc,
                mapFor(meta.segmented, newState.doc)
              );
            }
            return transaction.docChanged
              ? stateFor(newState.doc, value.sourceMap)
              : value;
          }
        },
        props: {
          decorations: state => markdownSyncKey.getState(state)?.decorations
        }
      })
    ];
  }
});

/** The Markdown of the editor's current document, if it could be written. */
export function currentMarkdown(state: EditorState): string | null {
  return markdownSyncKey.getState(state)?.serialized?.markdown ?? null;
}

/** Where each written top-level node is in `currentMarkdown`. */
export function currentSerialization(
  state: EditorState
): SerializedBlocks | null {
  return markdownSyncKey.getState(state)?.serialized ?? null;
}

/**
 * A transaction that loads `markdown` into the editor: only the top-level
 * nodes that differ are replaced (so the selection and the scroll position
 * survive an external reload), and the source map is rebuilt.
 */
export function replaceMarkdownTransaction(
  state: EditorState,
  markdown: string
): Transaction {
  const { schema } = state;
  const loaded = loadBlockDocument(markdown, schema);
  const next = loaded.content.map(json => schema.nodeFromJSON(json));
  const current = topLevelNodes(state.doc);
  let start = 0;
  while (
    start < current.length &&
    start < next.length &&
    current[start].eq(next[start])
  ) {
    start += 1;
  }
  let currentEnd = current.length;
  let nextEnd = next.length;
  while (
    currentEnd > start &&
    nextEnd > start &&
    current[currentEnd - 1].eq(next[nextEnd - 1])
  ) {
    currentEnd -= 1;
    nextEnd -= 1;
  }
  const offsetOf = (index: number) =>
    current.slice(0, index).reduce((sum, node) => sum + node.nodeSize, 0);
  const transaction = state.tr;
  if (start < currentEnd || start < nextEnd) {
    transaction.replaceWith(
      offsetOf(start),
      offsetOf(currentEnd),
      Fragment.fromArray(next.slice(start, nextEnd))
    );
  }
  const meta: MarkdownSyncMeta = { segmented: loaded.segmented };
  return transaction.setMeta(markdownSyncKey, meta);
}
