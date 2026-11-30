import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { TableMap } from '@tiptap/pm/tables';
import { BLOCK_NODES } from './block-schema';

/**
 * Adding and removing a table's last row: Enter in the last row, Tab in
 * the last cell (`TableKeys`, `table-node.ts`) and the "+" bar under a
 * table (`table-column-resize.ts`). A GFM table is a header row, then body
 * rows, so a new row is always a body row: one empty cell per column,
 * aligned like its column (the header cell's `align`, which the delimiter
 * row is written from). The table is then regenerated as GFM with the same
 * columns, so its widths comment, if any, stays valid.
 */

/** The table node at `position` in `doc`, if any. */
function tableAt(
  doc: ProseMirrorNode,
  position: number
): ProseMirrorNode | null {
  const node = doc.nodeAt(position);
  return node && node.type.name === BLOCK_NODES.table ? node : null;
}

/** A new empty body row for `table` (`null`: the table has no columns). */
function emptyBodyRow(table: ProseMirrorNode): ProseMirrorNode | null {
  const { nodes } = table.type.schema;
  const rowType = nodes[BLOCK_NODES.tableRow];
  const cellType = nodes[BLOCK_NODES.tableCell];
  if (!rowType || !cellType) {
    return null;
  }
  const map = TableMap.get(table);
  const cells: ProseMirrorNode[] = [];
  for (let column = 0; column < map.width; column += 1) {
    const header = table.nodeAt(map.map[column]);
    cells.push(cellType.create({ align: header?.attrs.align ?? null }));
  }
  return cells.length === 0 ? null : rowType.create(null, cells);
}

/**
 * Appends an empty body row to the table at `tablePosition` and puts the
 * caret in its cell at `column` (clamped to the columns), as its own undo
 * step. `null` when there is no table there.
 */
export function appendTableRowTransaction(
  state: EditorState,
  tablePosition: number,
  column: number
): Transaction | null {
  const table = tableAt(state.doc, tablePosition);
  const row = table ? emptyBodyRow(table) : null;
  if (!table || !row) {
    return null;
  }
  const rowPosition = tablePosition + table.nodeSize - 1;
  const transaction = state.tr.insert(rowPosition, row);
  const target = Math.min(Math.max(column, 0), row.childCount - 1);
  let cellPosition = rowPosition + 1;
  for (let index = 0; index < target; index += 1) {
    cellPosition += row.child(index).nodeSize;
  }
  transaction.setSelection(
    TextSelection.create(transaction.doc, cellPosition + 1)
  );
  return closeHistory(transaction.scrollIntoView());
}

/** Whether row `row` of `table` is a body row (not the header) with every cell empty. */
export function isEmptyBodyRow(table: ProseMirrorNode, row: number): boolean {
  const node = row > 0 ? table.maybeChild(row) : null;
  if (!node || node.childCount === 0) {
    return false;
  }
  let isEmpty = true;
  node.forEach(cell => {
    isEmpty = isEmpty && cell.content.size === 0;
  });
  return isEmpty;
}

/**
 * Deletes the last row of the table at `tablePosition` in `transaction`,
 * unless it is the header (the only row). `false` when nothing was deleted.
 */
export function deleteLastTableRow(
  transaction: Transaction,
  tablePosition: number
): boolean {
  const table = tableAt(transaction.doc, tablePosition);
  const last = table?.lastChild;
  if (!table || !last || table.childCount < 2) {
    return false;
  }
  const end = tablePosition + table.nodeSize - 1;
  transaction.delete(end - last.nodeSize, end);
  return true;
}
