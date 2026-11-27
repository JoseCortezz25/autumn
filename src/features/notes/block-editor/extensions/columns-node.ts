import { Extension, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  MAX_COLUMNS,
  MIN_COLUMNS,
  columnWeights
} from '../markdown/column-layout';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * Column layouts (`:::: columns`, `markdown/column-layout.ts`): a top-level
 * `columns` node holding 2–5 `column` nodes side by side, each holding any
 * blocks but another layout (the `layout` group is only allowed in the
 * document). Columns share the width equally unless a column's `width`
 * says otherwise; below the narrow pane width they stack (CSS).
 *
 * A layout that an edit leaves with one column is unwrapped (its blocks go
 * back to the top level); columns beyond the fifth join the fifth. Moves
 * and deletes (`block-units.ts`) already remove a column they empty.
 */

export const COLUMNS_GROUP = 'layout';

/** The `/` commands that insert a layout, by its number of columns. */
export const COLUMN_COMMAND_IDS = {
  columns2: 'columns2',
  columns3: 'columns3',
  columns4: 'columns4',
  columns5: 'columns5'
} as const;

export type ColumnCommandId =
  (typeof COLUMN_COMMAND_IDS)[keyof typeof COLUMN_COMMAND_IDS];

/** Number of columns a column command inserts. */
export function columnCountOf(id: ColumnCommandId): number {
  return Number(id.slice('columns'.length));
}

/** Copy of the layout's accessible names and of the `/` column commands. */
export interface ColumnLabels {
  /** `/` menu labels ("2 columns"…). */
  commands: Record<ColumnCommandId, string>;
  /** The layout (`role="group"`). */
  layout: (count: number) => string;
  /** One column (`role="group"`). */
  column: (index: number, count: number) => string;
  /** Shown in a column that holds only an empty line. */
  emptyColumn: string;
}

const LAYOUT_CLASS = 'block-editor__columns';
const COLUMN_CLASS = 'block-editor__column';

/**
 * The document: top-level blocks and column layouts (StarterKit's own
 * document allows blocks only).
 */
export const NoteDocument = Node.create({
  name: BLOCK_NODES.doc,

  topNode: true,

  content: `(block | ${COLUMNS_GROUP})+`
});

export const ColumnsNode = Node.create({
  name: BLOCK_NODES.columns,

  group: COLUMNS_GROUP,

  content: `${BLOCK_NODES.column}+`,

  isolating: true,

  selectable: false,

  draggable: false,

  parseHTML() {
    return [{ tag: 'div[data-columns]' }];
  },

  renderHTML() {
    return ['div', { 'data-columns': '', class: LAYOUT_CLASS }, 0];
  }
});

export const ColumnNode = Node.create({
  name: BLOCK_NODES.column,

  content: 'block+',

  isolating: true,

  selectable: false,

  draggable: false,

  addAttributes() {
    return {
      /** `width="40%"` as written; `null`: an equal share. */
      width: { default: null, rendered: false, keepOnSplit: true }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-column]' }];
  },

  renderHTML() {
    return ['div', { 'data-column': '', class: COLUMN_CLASS }, 0];
  }
});

/** Whether `node` is a column layout. */
export function isColumnsNode(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.columns;
}

/** Whether `node` is one column of a layout. */
export function isColumnNode(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.column;
}

/** The width attribute of a column (`null`: an equal share). */
export function columnWidthOf(column: ProseMirrorNode): string | null {
  const width: unknown = column.attrs.width;
  return typeof width === 'string' ? width : null;
}

function contentOf(node: ProseMirrorNode): ProseMirrorNode[] {
  const children: ProseMirrorNode[] = [];
  node.forEach(child => {
    children.push(child);
  });
  return children;
}

/**
 * Brings the layout at `position` back to 2–5 columns: one column left
 * unwraps it, columns beyond the fifth join the fifth. Returns whether it
 * changed anything.
 */
export function normalizeLayoutAt(
  transaction: Transaction,
  position: number
): boolean {
  const layout = transaction.doc.nodeAt(position);
  if (!layout || !isColumnsNode(layout)) {
    return false;
  }
  if (layout.childCount < MIN_COLUMNS) {
    const blocks = layout.childCount === 1 ? contentOf(layout.child(0)) : [];
    transaction.replaceWith(position, position + layout.nodeSize, blocks);
    return true;
  }
  if (layout.childCount > MAX_COLUMNS) {
    const columns = contentOf(layout);
    const kept = columns.slice(0, MAX_COLUMNS - 1);
    const last = columns.slice(MAX_COLUMNS - 1);
    const merged = last[0].type.create(
      last[0].attrs,
      last.flatMap(column => contentOf(column))
    );
    transaction.replaceWith(position + 1, position + layout.nodeSize - 1, [
      ...kept,
      merged
    ]);
    return true;
  }
  return false;
}

/** Unwraps or trims every layout outside 2–5 columns; `null` when all are fine. */
function normalizeLayouts(state: EditorState): Transaction | null {
  const positions: number[] = [];
  state.doc.forEach((node, offset) => {
    if (
      isColumnsNode(node) &&
      (node.childCount < MIN_COLUMNS || node.childCount > MAX_COLUMNS)
    ) {
      positions.push(offset);
    }
  });
  if (positions.length === 0) {
    return null;
  }
  const transaction = state.tr;
  // From the end: earlier positions stay valid.
  for (const position of positions.reverse()) {
    normalizeLayoutAt(transaction, position);
  }
  return transaction;
}

/** Accessible names and widths of every layout and column. */
function layoutDecorations(
  doc: ProseMirrorNode,
  labelsOf: () => ColumnLabels
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.forEach((layout, offset) => {
    if (!isColumnsNode(layout)) {
      return;
    }
    const labels = labelsOf();
    const count = layout.childCount;
    decorations.push(
      Decoration.node(offset, offset + layout.nodeSize, {
        role: 'group',
        'aria-label': labels.layout(count),
        'data-column-count': String(count)
      })
    );
    const weights = columnWeights(contentOf(layout).map(columnWidthOf));
    let position = offset + 1;
    layout.forEach((column, _offset, index) => {
      decorations.push(
        Decoration.node(position, position + column.nodeSize, {
          role: 'group',
          'aria-label': labels.column(index + 1, count),
          style: `flex-grow: ${weights[index]}`
        })
      );
      const only = column.firstChild;
      if (
        column.childCount === 1 &&
        only &&
        only.type.name === BLOCK_NODES.paragraph &&
        only.childCount === 0
      ) {
        // An empty column would not show at all: a hint (CSS, never text).
        decorations.push(
          Decoration.node(position + 1, position + 1 + only.nodeSize, {
            class: 'block-editor__placeholder',
            'data-placeholder': labels.emptyColumn
          })
        );
      }
      position += column.nodeSize;
    });
  });
  return decorations.length > 0
    ? DecorationSet.create(doc, decorations)
    : DecorationSet.empty;
}

const columnsKey = new PluginKey<DecorationSet>('columnLayouts');

export interface ColumnLayoutsOptions {
  runtime: BlockEditorRuntime;
}

/** The layouts' accessible names and widths, and the 2–5 columns rule. */
export const ColumnLayouts = Extension.create<ColumnLayoutsOptions>({
  name: 'columnLayouts',

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    // Read when a layout shows: the copy comes from the latest props.
    const labelsOf = () => runtime.columnLabels;
    return [
      new Plugin<DecorationSet>({
        key: columnsKey,
        state: {
          init: (_config, state) => layoutDecorations(state.doc, labelsOf),
          apply: (transaction, value, _old, state) =>
            transaction.docChanged
              ? layoutDecorations(state.doc, labelsOf)
              : value
        },
        appendTransaction: (transactions, _old, state) =>
          transactions.some(transaction => transaction.docChanged)
            ? normalizeLayouts(state)
            : null,
        props: {
          decorations: state => columnsKey.getState(state)
        }
      })
    ];
  }
});
