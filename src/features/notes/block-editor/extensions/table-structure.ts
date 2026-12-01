import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import type {
  Node as ProseMirrorNode,
  NodeType,
  Schema
} from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { TableAlignment } from '../../model/markdown-table';
import { isTableTint } from '../../model/table-style';
import type { TableTint } from '../../model/table-style';
import {
  fitTableWidths,
  fitTableWidthsToSpace,
  isAutoTableWidths,
  sameTableWidths
} from '../../model/table-widths';
import type { TableColumnWidth } from '../../model/table-widths';
import { deleteUnitTransaction, blockUnitAt } from '../block-units';
import { BLOCK_NODES } from './block-schema';

/**
 * The structure and style of a block editor table, changed as Notion's row
 * and column menus and the table's block menu do: insert, duplicate, clear,
 * delete and move rows and columns, the header row and header column, row
 * and column tints, and "Fit to width". Every change is one transaction and
 * one undo step (`closeHistory`), and keeps the table's metadata in step:
 *
 * - a row's tint is its row node's `tint`, so it follows the row wherever
 *   it goes (insert, delete, duplicate, move, the rows Enter, Tab and the
 *   "+" bar add);
 * - a column's width (`columnWidths`), tint (`columnTints`) and alignment
 *   (every cell's `align`, written from the first row) are spliced with
 *   the column: a new column is `auto`, untinted and unaligned, a
 *   duplicate copies them, a deleted column drops them;
 * - cells are retyped by row: the first row's are `tableHeader` (GFM
 *   writes it as the header, whatever the header row setting), the others
 *   `tableCell`, so deleting or moving the first row promotes the next one.
 *
 * Deleting a table's only row or only column deletes the table (one undo
 * step), as nothing of it would be left to write as GFM.
 */

export const TABLE_AXES = { row: 'row', column: 'column' } as const;

export type TableAxis = (typeof TABLE_AXES)[keyof typeof TABLE_AXES];

export const TABLE_SIDES = { before: 'before', after: 'after' } as const;

/** Insert above / left (`before`) or below / right (`after`). */
export type TableSide = (typeof TABLE_SIDES)[keyof typeof TABLE_SIDES];

/** The table node at `position` in `doc`, if any. */
export function tableNodeAt(
  doc: ProseMirrorNode,
  position: number
): ProseMirrorNode | null {
  const node = position >= 0 ? doc.nodeAt(position) : null;
  return node && node.type.name === BLOCK_NODES.table ? node : null;
}

/** Number of rows / columns of a table node. */
export function tableSize(table: ProseMirrorNode): {
  rows: number;
  columns: number;
} {
  return { rows: table.childCount, columns: table.firstChild?.childCount ?? 0 };
}

function alignmentOf(value: unknown): TableAlignment {
  return value === 'left' || value === 'center' || value === 'right'
    ? value
    : null;
}

/** A table as a grid: rows of cells, and what belongs to each column. */
interface TableGrid {
  rows: Array<{ tint: TableTint | null; cells: Array<ProseMirrorNode | null> }>;
  widths: TableColumnWidth[];
  tints: Array<TableTint | null>;
  alignments: TableAlignment[];
}

function gridOf(table: ProseMirrorNode): TableGrid {
  const { columns } = tableSize(table);
  const rows: TableGrid['rows'] = [];
  table.forEach(row => {
    const cells: Array<ProseMirrorNode | null> = [];
    for (let column = 0; column < columns; column += 1) {
      cells.push(row.maybeChild(column));
    }
    rows.push({
      tint: isTableTint(row.attrs.tint) ? row.attrs.tint : null,
      cells
    });
  });
  const widthsValue: unknown = table.attrs.columnWidths;
  const tintsValue: unknown = table.attrs.columnTints;
  return {
    rows,
    widths: fitTableWidths(
      Array.isArray(widthsValue)
        ? widthsValue.map((width: unknown) =>
            typeof width === 'number' && width > 0 ? width : null
          )
        : null,
      columns
    ),
    tints: Array.from({ length: columns }, (_, index) => {
      const tint: unknown = Array.isArray(tintsValue)
        ? tintsValue[index]
        : null;
      return isTableTint(tint) ? tint : null;
    }),
    alignments: Array.from({ length: columns }, (_, index) =>
      alignmentOf(table.firstChild?.maybeChild(index)?.attrs.align)
    )
  };
}

/** The cell type of row `row`: the first row's cells are header cells. */
export function cellTypeOfRow(schema: Schema, row: number): NodeType {
  return schema.nodes[
    row === 0 ? BLOCK_NODES.tableHeader : BLOCK_NODES.tableCell
  ];
}

/** `table` rebuilt from `grid` (cells retyped by row, aligned by column). */
function tableFromGrid(
  table: ProseMirrorNode,
  grid: TableGrid
): ProseMirrorNode {
  const { schema } = table.type;
  const rowType = schema.nodes[BLOCK_NODES.tableRow];
  const rows = grid.rows.map((row, rowIndex) => {
    const cellType = cellTypeOfRow(schema, rowIndex);
    const cells = row.cells.map((cell, column) =>
      cellType.create(
        {
          ...(cell?.attrs ?? {}),
          align: grid.alignments[column] ?? null
        },
        cell?.content ?? null
      )
    );
    return rowType.create({ tint: row.tint }, cells);
  });
  return table.type.create(
    {
      ...table.attrs,
      columnWidths: isAutoTableWidths(grid.widths) ? null : grid.widths,
      columnTints: grid.tints.every(tint => tint === null) ? null : grid.tints
    },
    Fragment.fromArray(rows)
  );
}

/** Document position before the cell at `row`, `column` of the table at `position`. */
export function tableCellPosition(
  table: ProseMirrorNode,
  position: number,
  row: number,
  column: number
): number | null {
  if (row < 0 || row >= table.childCount) {
    return null;
  }
  let at = position + 1;
  for (let index = 0; index < row; index += 1) {
    at += table.child(index).nodeSize;
  }
  const cells = table.child(row);
  if (column < 0 || column >= cells.childCount) {
    return null;
  }
  at += 1;
  for (let index = 0; index < column; index += 1) {
    at += cells.child(index).nodeSize;
  }
  return at;
}

/** Puts the caret at the end of cell `row`, `column` (clamped) of the table at `position`. */
function caretInTable(
  transaction: Transaction,
  position: number,
  row: number,
  column: number
): void {
  const table = tableNodeAt(transaction.doc, position);
  if (!table) {
    return;
  }
  const { rows, columns } = tableSize(table);
  const clampedRow = Math.min(Math.max(row, 0), rows - 1);
  const clampedColumn = Math.min(Math.max(column, 0), columns - 1);
  const cell = tableCellPosition(table, position, clampedRow, clampedColumn);
  const node = cell === null ? null : transaction.doc.nodeAt(cell);
  if (cell !== null && node) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, cell + 1 + node.content.size)
    );
  }
}

/** `table` (at `position`) replaced by the table `grid` gives, as one undo step. */
function gridTransaction(
  state: EditorState,
  position: number,
  table: ProseMirrorNode,
  grid: TableGrid,
  caret: { row: number; column: number }
): Transaction {
  const transaction = state.tr.replaceWith(
    position,
    position + table.nodeSize,
    tableFromGrid(table, grid)
  );
  caretInTable(transaction, position, caret.row, caret.column);
  return closeHistory(transaction.scrollIntoView());
}

/**
 * Deletes the table at `position` (its last row or column went), as one
 * undo step; the caret goes to the nearest place left.
 */
export function deleteTableTransaction(
  state: EditorState,
  position: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table) {
    return null;
  }
  if (blockUnitAt(state.doc, position)) {
    return deleteUnitTransaction(state, position);
  }
  const $table = state.doc.resolve(position);
  const transaction = state.tr;
  const paragraph = state.schema.nodes[BLOCK_NODES.paragraph];
  if ($table.parent.childCount === 1 && paragraph) {
    // The only block of a quote, callout or item: an empty line stays.
    transaction.replaceWith(
      position,
      position + table.nodeSize,
      paragraph.create()
    );
  } else {
    transaction.delete(position, position + table.nodeSize);
  }
  const at = Math.min(position, transaction.doc.content.size);
  transaction.setSelection(Selection.near(transaction.doc.resolve(at), 1));
  return closeHistory(transaction.scrollIntoView());
}

function emptyCell(table: ProseMirrorNode): ProseMirrorNode {
  return table.type.schema.nodes[BLOCK_NODES.tableCell].create();
}

/** An empty copy of `cell` (its attributes kept, its mark order reset). */
function clearedCell(cell: ProseMirrorNode | null, table: ProseMirrorNode) {
  return cell
    ? cell.type.create({ ...cell.attrs, markOrder: null })
    : emptyCell(table);
}

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

/** An empty row above (`before`) or below (`after`) row `index`; caret in its first cell. */
export function insertTableRowTransaction(
  state: EditorState,
  position: number,
  index: number,
  side: TableSide
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= table.childCount) {
    return null;
  }
  const grid = gridOf(table);
  const at = side === TABLE_SIDES.before ? index : index + 1;
  grid.rows.splice(at, 0, {
    tint: null,
    cells: grid.alignments.map(() => emptyCell(table))
  });
  return gridTransaction(state, position, table, grid, { row: at, column: 0 });
}

/** A copy of row `index` (cells and tint) right below it; caret in the copy. */
export function duplicateTableRowTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= table.childCount) {
    return null;
  }
  const grid = gridOf(table);
  const row = grid.rows[index];
  grid.rows.splice(index + 1, 0, { tint: row.tint, cells: [...row.cells] });
  return gridTransaction(state, position, table, grid, {
    row: index + 1,
    column: 0
  });
}

/** Every cell of row `index` emptied (the row, its tint and the alignments stay). */
export function clearTableRowTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= table.childCount) {
    return null;
  }
  const grid = gridOf(table);
  const row = grid.rows[index];
  row.cells = row.cells.map(cell => clearedCell(cell, table));
  return gridTransaction(state, position, table, grid, {
    row: index,
    column: 0
  });
}

/**
 * Deletes row `index` (the next row is promoted when it is the first); the
 * only row deletes the table.
 */
export function deleteTableRowTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= table.childCount) {
    return null;
  }
  if (table.childCount === 1) {
    return deleteTableTransaction(state, position);
  }
  const grid = gridOf(table);
  grid.rows.splice(index, 1);
  return gridTransaction(state, position, table, grid, {
    row: Math.min(index, grid.rows.length - 1),
    column: 0
  });
}

/** Moves row `from` to index `to` (in the table without it, i.e. its final index). */
export function moveTableRowTransaction(
  state: EditorState,
  position: number,
  from: number,
  to: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  const rows = table?.childCount ?? 0;
  if (
    !table ||
    from === to ||
    from < 0 ||
    from >= rows ||
    to < 0 ||
    to >= rows
  ) {
    return null;
  }
  const grid = gridOf(table);
  const [row] = grid.rows.splice(from, 1);
  grid.rows.splice(to, 0, row);
  return gridTransaction(state, position, table, grid, { row: to, column: 0 });
}

/** Sets (or, with `null`, removes) the tint of row `index`, as one undo step. */
export function setTableRowTintTransaction(
  state: EditorState,
  position: number,
  index: number,
  tint: TableTint | null
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  const row = table?.maybeChild(index);
  if (!table || !row || (row.attrs.tint ?? null) === tint) {
    return null;
  }
  let rowPosition = position + 1;
  for (let at = 0; at < index; at += 1) {
    rowPosition += table.child(at).nodeSize;
  }
  return closeHistory(
    state.tr.setNodeMarkup(rowPosition, undefined, { ...row.attrs, tint })
  );
}

/* ------------------------------------------------------------------ */
/* Columns                                                             */
/* ------------------------------------------------------------------ */

function spliceColumn(
  grid: TableGrid,
  at: number,
  remove: number,
  insert?: {
    cells: Array<ProseMirrorNode | null>;
    width: TableColumnWidth;
    tint: TableTint | null;
    alignment: TableAlignment;
  }
): void {
  grid.rows.forEach((row, rowIndex) => {
    if (insert) {
      row.cells.splice(at, remove, insert.cells[rowIndex] ?? null);
    } else {
      row.cells.splice(at, remove);
    }
  });
  if (insert) {
    grid.widths.splice(at, remove, insert.width);
    grid.tints.splice(at, remove, insert.tint);
    grid.alignments.splice(at, remove, insert.alignment);
  } else {
    grid.widths.splice(at, remove);
    grid.tints.splice(at, remove);
    grid.alignments.splice(at, remove);
  }
}

function columnCount(table: ProseMirrorNode): number {
  return tableSize(table).columns;
}

/** An empty `auto` column left (`before`) or right (`after`) of column `index`. */
export function insertTableColumnTransaction(
  state: EditorState,
  position: number,
  index: number,
  side: TableSide
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= columnCount(table)) {
    return null;
  }
  const grid = gridOf(table);
  const at = side === TABLE_SIDES.before ? index : index + 1;
  spliceColumn(grid, at, 0, {
    cells: grid.rows.map(() => emptyCell(table)),
    width: null,
    tint: null,
    alignment: null
  });
  return gridTransaction(state, position, table, grid, { row: 0, column: at });
}

/** A copy of column `index` (cells, width, tint, alignment) right of it. */
export function duplicateTableColumnTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= columnCount(table)) {
    return null;
  }
  const grid = gridOf(table);
  spliceColumn(grid, index + 1, 0, {
    cells: grid.rows.map(row => row.cells[index] ?? null),
    width: grid.widths[index] ?? null,
    tint: grid.tints[index] ?? null,
    alignment: grid.alignments[index] ?? null
  });
  return gridTransaction(state, position, table, grid, {
    row: 0,
    column: index + 1
  });
}

/** Every cell of column `index` emptied (its width, tint and alignment stay). */
export function clearTableColumnTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= columnCount(table)) {
    return null;
  }
  const grid = gridOf(table);
  for (const row of grid.rows) {
    row.cells[index] = clearedCell(row.cells[index] ?? null, table);
  }
  return gridTransaction(state, position, table, grid, {
    row: 0,
    column: index
  });
}

/** Deletes column `index` with its width and tint; the only column deletes the table. */
export function deleteTableColumnTransaction(
  state: EditorState,
  position: number,
  index: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  const columns = table ? columnCount(table) : 0;
  if (!table || index < 0 || index >= columns) {
    return null;
  }
  if (columns === 1) {
    return deleteTableTransaction(state, position);
  }
  const grid = gridOf(table);
  spliceColumn(grid, index, 1);
  return gridTransaction(state, position, table, grid, {
    row: 0,
    column: Math.min(index, columns - 2)
  });
}

/** Moves column `from` to index `to` (its final index), with its width, tint and alignment. */
export function moveTableColumnTransaction(
  state: EditorState,
  position: number,
  from: number,
  to: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  const columns = table ? columnCount(table) : 0;
  if (
    !table ||
    from === to ||
    from < 0 ||
    from >= columns ||
    to < 0 ||
    to >= columns
  ) {
    return null;
  }
  const grid = gridOf(table);
  const moved = {
    cells: grid.rows.map(row => row.cells[from] ?? null),
    width: grid.widths[from] ?? null,
    tint: grid.tints[from] ?? null,
    alignment: grid.alignments[from] ?? null
  };
  spliceColumn(grid, from, 1);
  spliceColumn(grid, to, 0, moved);
  return gridTransaction(state, position, table, grid, { row: 0, column: to });
}

/** Sets (or, with `null`, removes) the tint of column `index`, as one undo step. */
export function setTableColumnTintTransaction(
  state: EditorState,
  position: number,
  index: number,
  tint: TableTint | null
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || index < 0 || index >= columnCount(table)) {
    return null;
  }
  const { tints } = gridOf(table);
  if (tints[index] === tint) {
    return null;
  }
  tints[index] = tint;
  return closeHistory(
    state.tr.setNodeMarkup(position, undefined, {
      ...table.attrs,
      columnTints: tints.every(value => value === null) ? null : tints
    })
  );
}

/* ------------------------------------------------------------------ */
/* Table settings                                                      */
/* ------------------------------------------------------------------ */

export const TABLE_HEADERS = {
  row: 'headerRow',
  column: 'headerColumn'
} as const;

export type TableHeader = (typeof TABLE_HEADERS)[keyof typeof TABLE_HEADERS];

/** Whether the table at `position` shows its header row / header column. */
export function isTableHeaderOn(
  table: ProseMirrorNode,
  header: TableHeader
): boolean {
  return header === TABLE_HEADERS.row
    ? table.attrs.headerRow !== false
    : table.attrs.headerColumn === true;
}

/** Turns the header row or header column of the table at `position` on or off. */
export function setTableHeaderTransaction(
  state: EditorState,
  position: number,
  header: TableHeader,
  isOn: boolean
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  if (!table || isTableHeaderOn(table, header) === isOn) {
    return null;
  }
  return closeHistory(
    state.tr.setNodeMarkup(position, undefined, {
      ...table.attrs,
      [header]: isOn
    })
  );
}

/**
 * "Fit to width": column widths that fill `space` px, each column's share
 * in proportion to its `rendered` width, as one undo step. `null` when
 * there is no table there or nothing would change.
 */
export function fitTableToWidthTransaction(
  state: EditorState,
  position: number,
  rendered: ReadonlyArray<number>,
  space: number
): Transaction | null {
  const table = tableNodeAt(state.doc, position);
  const columns = table ? columnCount(table) : 0;
  if (!table || rendered.length !== columns || columns === 0) {
    return null;
  }
  const widths = fitTableWidthsToSpace(rendered, space);
  const current = gridOf(table).widths;
  if (sameTableWidths(widths, current)) {
    return null;
  }
  return closeHistory(
    state.tr.setNodeMarkup(position, undefined, {
      ...table.attrs,
      columnWidths: widths
    })
  );
}
