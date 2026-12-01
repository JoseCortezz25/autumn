import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { cellTint } from '../../model/table-style';
import type { TableTint } from '../../model/table-style';
import {
  tableColumnTints,
  tableRowTints
} from '../markdown/block-markdown-renderer';
import { BLOCK_NODES } from './block-schema';
import { cellTypeOfRow } from './table-structure';

/**
 * How a block editor table looks from its style (`model/table-style.ts`)
 * and the invariant its cells keep:
 *
 * - Cell types follow rows: the first row's cells are `tableHeader`, the
 *   others `tableCell` (GFM writes the first row as the header). Any
 *   transaction that breaks this (a header cell emptied by a DOM edit, a
 *   pasted or moved row) is followed by one that retypes the cells, so a
 *   header cell never stays a `td` until the note is loaded again.
 * - Cell decorations: `block-editor__cell--header` on the first row's cells
 *   while the header row is on and on the first column's while the header
 *   column is on; `block-editor__cell--tint-<color>` from the row's tint,
 *   else the column's (a row tint wins where they cross); and an ARIA role
 *   when the element does not say it: `cell` on a first-row `th` with the
 *   header row off, `rowheader` on a header column's cells.
 */

export const HEADER_CELL_CLASS = 'block-editor__cell--header';
export const TINT_CLASS_PREFIX = 'block-editor__cell--tint-';

/** The tint class of a cell (`null`: untinted). */
export function tintClass(tint: TableTint | null): string | null {
  return tint === null ? null : `${TINT_CLASS_PREFIX}${tint}`;
}

const isTable = (node: ProseMirrorNode) => node.type.name === BLOCK_NODES.table;

/** Calls `visit` for every table of `doc`, with the position before it. */
function eachTable(
  doc: ProseMirrorNode,
  visit: (table: ProseMirrorNode, position: number) => void
): void {
  doc.descendants((node, position) => {
    if (isTable(node)) {
      visit(node, position);
      return false;
    }
    return !node.isTextblock;
  });
}

/**
 * Calls `visit` for every table of `doc` that is not the very same node
 * in `previous` (unchanged subtrees are skipped).
 */
function eachChangedTable(
  previous: ProseMirrorNode,
  doc: ProseMirrorNode,
  visit: (table: ProseMirrorNode, position: number) => void
): void {
  const walk = (
    before: ProseMirrorNode | null,
    node: ProseMirrorNode,
    start: number
  ) => {
    node.forEach((child, offset, index) => {
      const old =
        before && index < before.childCount ? before.child(index) : null;
      if (old === child) {
        return;
      }
      const position = start + offset;
      if (isTable(child)) {
        visit(child, position);
      } else if (!child.isTextblock && !child.isLeaf) {
        walk(old, child, position + 1);
      }
    });
  };
  walk(previous, doc, 0);
}

/**
 * The transaction that retypes the cells of the changed tables by row
 * (header cells in the first row, body cells below), or `null` when every
 * cell already has its type.
 */
export function retypeTableCells(
  previous: EditorState,
  state: EditorState
): Transaction | null {
  const transaction = state.tr;
  eachChangedTable(previous.doc, state.doc, (table, position) => {
    let rowPosition = position + 1;
    table.forEach((row, _offset, rowIndex) => {
      const type = cellTypeOfRow(state.schema, rowIndex);
      let cellPosition = rowPosition + 1;
      row.forEach(cell => {
        if (cell.type !== type) {
          transaction.setNodeMarkup(cellPosition, type, cell.attrs);
        }
        cellPosition += cell.nodeSize;
      });
      rowPosition += row.nodeSize;
    });
  });
  // Part of the change it follows (history groups appended transactions).
  return transaction.docChanged ? transaction : null;
}

/** The decorations of one table's cells. */
function tableDecorations(
  table: ProseMirrorNode,
  position: number,
  into: Decoration[]
): void {
  const headerRow = table.attrs.headerRow !== false;
  const headerColumn = table.attrs.headerColumn === true;
  const columns = table.firstChild?.childCount ?? 0;
  const rowTints = tableRowTints(table);
  const columnTints = tableColumnTints(table, columns);
  let rowPosition = position + 1;
  table.forEach((row, _offset, rowIndex) => {
    let cellPosition = rowPosition + 1;
    row.forEach((cell, _cellOffset, column) => {
      const classes: string[] = [];
      const isHeaderRowCell = rowIndex === 0 && headerRow;
      const isHeaderColumnCell = column === 0 && headerColumn;
      if (isHeaderRowCell || isHeaderColumnCell) {
        classes.push(HEADER_CELL_CLASS);
      }
      const tint = tintClass(
        cellTint(rowTints[rowIndex] ?? null, columnTints[column] ?? null)
      );
      if (tint) {
        classes.push(tint);
      }
      const attributes: Record<string, string> = {};
      if (classes.length > 0) {
        attributes.class = classes.join(' ');
      }
      if (!isHeaderRowCell && isHeaderColumnCell) {
        attributes.role = 'rowheader';
      } else if (rowIndex === 0 && !headerRow) {
        attributes.role = 'cell';
      }
      if (Object.keys(attributes).length > 0) {
        into.push(
          Decoration.node(
            cellPosition,
            cellPosition + cell.nodeSize,
            attributes
          )
        );
      }
      cellPosition += cell.nodeSize;
    });
    rowPosition += row.nodeSize;
  });
}

function decorationsOf(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  eachTable(doc, (table, position) =>
    tableDecorations(table, position, decorations)
  );
  return decorations.length > 0
    ? DecorationSet.create(doc, decorations)
    : DecorationSet.empty;
}

const tableAppearanceKey = new PluginKey<DecorationSet>('tableAppearance');

export const TableAppearance = Extension.create({
  name: 'tableAppearance',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: tableAppearanceKey,
        state: {
          init: (_config, state) => decorationsOf(state.doc),
          apply: (transaction, value, previous, state) => {
            if (!transaction.docChanged) {
              return value;
            }
            // Only a change to a table redraws its cells; any other edit
            // moves the existing decorations along.
            let isTableChanged = false;
            eachChangedTable(previous.doc, state.doc, () => {
              isTableChanged = true;
            });
            return isTableChanged
              ? decorationsOf(state.doc)
              : value.map(transaction.mapping, state.doc);
          }
        },
        props: {
          decorations: state => tableAppearanceKey.getState(state)
        },
        appendTransaction: (transactions, previous, state) =>
          transactions.some(transaction => transaction.docChanged)
            ? retypeTableCells(previous, state)
            : null
      })
    ];
  }
});
