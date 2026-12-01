import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { Selection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { BLOCK_NODES } from './extensions/block-schema';

/**
 * "Turn into database" for a block editor table (Notion's simple table →
 * database). The mapping:
 *
 * - the first column is each row's title; every other column becomes a
 *   text column named after its header cell, or `columnName(n)` (n: the
 *   column's number in the table, from 1) when the header row is off or
 *   the header cell is empty;
 * - with the header row on, every row below it is a database row; with it
 *   off, every row (the first one included) is;
 * - a cell's inline Markdown becomes plain text: marks go, a wiki-link
 *   gives its alias or target, a link chip its URL.
 *
 * Then the table block (its metadata comments included) is replaced by the
 * database's embed block, as one undo step; the database itself stays.
 */

/** What a database is created from (the databases feature's `TableDatabaseSource`). */
export interface TableDatabaseSource {
  /** Names of the text columns (the table's columns after the first). */
  columns: string[];
  rows: Array<{ title: string; values: string[] }>;
}

/** A table cell's content as plain text. */
export function tableCellPlainText(cell: ProseMirrorNode): string {
  let text = '';
  cell.forEach(child => {
    if (child.isText) {
      text += child.text ?? '';
    } else if (child.type.name === BLOCK_NODES.wikilink) {
      const alias: unknown = child.attrs.alias;
      const target: unknown = child.attrs.target;
      text +=
        typeof alias === 'string' && alias !== ''
          ? alias
          : typeof target === 'string'
            ? target
            : '';
    } else if (child.type.name === BLOCK_NODES.linkChip) {
      const href: unknown = child.attrs.href;
      text += typeof href === 'string' ? href : '';
    } else {
      text += child.textContent;
    }
  });
  return text.trim();
}

/** The columns and rows a database made from `table` gets. */
export function tableDatabaseSource(
  table: ProseMirrorNode,
  columnName: (column: number) => string
): TableDatabaseSource {
  const hasHeader = table.attrs.headerRow !== false;
  const rows: ProseMirrorNode[] = [];
  table.forEach(row => {
    rows.push(row);
  });
  const header = rows[0];
  const width = header?.childCount ?? 0;
  const columns: string[] = [];
  for (let column = 1; column < width; column += 1) {
    const cell = hasHeader ? header?.maybeChild(column) : null;
    const name = cell ? tableCellPlainText(cell) : '';
    columns.push(name === '' ? columnName(column + 1) : name);
  }
  return {
    columns,
    rows: (hasHeader ? rows.slice(1) : rows).map(row => {
      const cells: string[] = [];
      for (let column = 0; column < width; column += 1) {
        const cell = row.maybeChild(column);
        cells.push(cell ? tableCellPlainText(cell) : '');
      }
      const [title = '', ...values] = cells;
      return { title, values };
    })
  };
}

/** Where `table` (that very node) is in `doc`, if it still is. */
export function positionOfNode(
  doc: ProseMirrorNode,
  node: ProseMirrorNode
): number | null {
  let found: number | null = null;
  doc.descendants((child, position) => {
    if (found !== null) {
      return false;
    }
    if (child === node) {
      found = position;
      return false;
    }
    return !child.isTextblock;
  });
  return found;
}

/**
 * Replaces the table at `position` with the embed block of the database
 * `fence` (`buildDatabaseBlock`), as one undo step; the caret goes after
 * it. `null` when there is no table there.
 */
export function replaceTableWithDatabaseTransaction(
  state: EditorState,
  position: number,
  fence: string
): Transaction | null {
  const table = state.doc.nodeAt(position);
  const embed = state.schema.nodes[BLOCK_NODES.databaseEmbed];
  if (!table || table.type.name !== BLOCK_NODES.table || !embed) {
    return null;
  }
  const transaction = state.tr.replaceWith(
    position,
    position + table.nodeSize,
    embed.create({ markdown: fence })
  );
  const after = position + (transaction.doc.nodeAt(position)?.nodeSize ?? 0);
  transaction.setSelection(Selection.near(transaction.doc.resolve(after), 1));
  return closeHistory(transaction.scrollIntoView());
}
