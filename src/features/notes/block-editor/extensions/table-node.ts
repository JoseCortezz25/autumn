import { Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { Decoration, EditorView, NodeView } from '@tiptap/pm/view';
import { createTableGrid, focusTableCell } from '../../editor/table-grid';
import type { CellTarget, TableGrid } from '../../editor/table-grid';
import { findCellsOf } from './find-in-note';
import type { FindCellMatch } from './find-in-note';
import type { MarkdownTable, TableAlignment } from '../../model/markdown-table';
import { BLOCK_NODES } from './block-schema';

/**
 * A GFM table, edited like the Live editor's table widget: a grid of plain
 * text cells (Markdown inside a cell shows literally); typing never touches
 * the note, a commit (Enter, Tab, blur) writes the table as one undo step
 * and focus moves to the target cell. The table keeps the Markdown it was
 * written as (`markdown`), so it is written back as is until a cell
 * changes; then it is regenerated, as Live does.
 */

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => (typeof item === 'string' ? item : ''))
    : [];
}

function alignmentOf(value: unknown): TableAlignment {
  return value === 'left' || value === 'center' || value === 'right'
    ? value
    : null;
}

/** The plain-text table a table node holds. */
export function tableModelOf(node: ProseMirrorNode): MarkdownTable {
  const { header, rows, alignments } = node.attrs;
  return {
    header: stringList(header),
    rows: Array.isArray(rows) ? rows.map(stringList) : [],
    alignments: Array.isArray(alignments) ? alignments.map(alignmentOf) : []
  };
}

/**
 * Cell focus to restore once a commit (or an insertion) creates the table's
 * view. Keyed by the view and the table position, so only that table
 * consumes it. `selectsText`: the cell's text is selected (typing replaces
 * it), otherwise the caret goes to its end.
 */
let pendingFocus:
  | (CellTarget & {
      view: EditorView;
      position: number;
      selectsText?: boolean;
    })
  | null = null;

/**
 * Focuses a cell of the table that will be drawn at `position` (the `/`
 * menu's new table: its first header cell, text selected).
 */
export function requestTableCellFocus(
  view: EditorView,
  position: number,
  target: CellTarget,
  selectsText: boolean
): void {
  pendingFocus = { ...target, view, position, selectsText };
}

/** Selects the whole text of `cell` (focusing it). */
function selectCellText(cell: HTMLElement | undefined): void {
  if (!cell) {
    return;
  }
  cell.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(cell);
  selection?.removeAllRanges();
  selection?.addRange(range);
}

const FIND_MATCH_CLASS = 'cm-find-match';
const FIND_ACTIVE_CLASS = 'cm-find-match-active';

/**
 * Shows find matches inside the grid's cells (`<mark>`-like spans around
 * the matched text), the active one ringed. A cell being edited keeps its
 * plain text; cells without matches get their plain text back.
 */
function showFindCells(
  grid: TableGrid,
  table: MarkdownTable,
  matches: ReadonlyArray<FindCellMatch>
): void {
  grid.cells.forEach((cells, row) => {
    cells.forEach((cell, column) => {
      const text =
        (row === 0 ? table.header : table.rows[row - 1])?.[column] ?? '';
      const inCell = matches
        .filter(match => match.row === row && match.column === column)
        .sort((left, right) => left.offset - right.offset);
      const isMarked = cell.dataset.findMarked === 'true';
      if (
        cell === document.activeElement ||
        (!isMarked && inCell.length === 0)
      ) {
        return;
      }
      if (inCell.length === 0) {
        delete cell.dataset.findMarked;
        cell.textContent = text;
        return;
      }
      cell.dataset.findMarked = 'true';
      const pieces: Array<string | HTMLElement> = [];
      let offset = 0;
      for (const match of inCell) {
        pieces.push(text.slice(offset, match.offset));
        const mark = document.createElement('span');
        mark.className = match.isActive
          ? `${FIND_MATCH_CLASS} ${FIND_ACTIVE_CLASS}`
          : FIND_MATCH_CLASS;
        mark.textContent = text.slice(
          match.offset,
          match.offset + match.length
        );
        pieces.push(mark);
        offset = match.offset + match.length;
      }
      pieces.push(text.slice(offset));
      cell.replaceChildren(...pieces.filter(piece => piece !== ''));
    });
  });
}

function sameTable(left: MarkdownTable, right: MarkdownTable): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

class TableNodeView implements NodeView {
  dom: HTMLElement;

  private node: ProseMirrorNode;

  private readonly grid: TableGrid;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    decorations: ReadonlyArray<Decoration>
  ) {
    this.node = node;
    const grid = createTableGrid({
      table: tableModelOf(node),
      commit: (next, focus) => this.commit(next, focus)
    });
    this.grid = grid;
    this.dom = grid.dom;
    showFindCells(grid, tableModelOf(node), findCellsOf(decorations));
    const position = getPos();
    if (pendingFocus?.view === view && pendingFocus.position === position) {
      const { row, column, selectsText } = pendingFocus;
      pendingFocus = null;
      requestAnimationFrame(() => {
        const cell = grid.cells[row]?.[column];
        if (selectsText) {
          selectCellText(cell);
        } else {
          focusTableCell(cell);
        }
      });
    }
  }

  private commit(next: MarkdownTable, focus: CellTarget | null): boolean {
    const position = this.getPos();
    if (position === undefined || !this.dom.isConnected) {
      return false;
    }
    const node = this.view.state.doc.nodeAt(position);
    if (!node || node.type !== this.node.type) {
      return false;
    }
    pendingFocus = focus ? { ...focus, view: this.view, position } : null;
    const transaction = this.view.state.tr.setNodeMarkup(position, undefined, {
      ...node.attrs,
      header: next.header,
      rows: next.rows,
      alignments: next.alignments
    });
    this.view.dispatch(closeHistory(transaction));
    return true;
  }

  update(
    node: ProseMirrorNode,
    decorations: ReadonlyArray<Decoration>
  ): boolean {
    if (
      node.type !== this.node.type ||
      !sameTable(tableModelOf(node), tableModelOf(this.node))
    ) {
      return false;
    }
    this.node = node;
    showFindCells(this.grid, tableModelOf(node), findCellsOf(decorations));
    return true;
  }

  /** Events inside the grid belong to the cells, never to the editor. */
  stopEvent(): boolean {
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export const TableNode = Node.create({
  name: BLOCK_NODES.table,

  group: 'block',

  atom: true,

  selectable: true,

  draggable: false,

  addAttributes() {
    return {
      header: { default: [], rendered: false },
      rows: { default: [], rendered: false },
      alignments: { default: [], rendered: false },
      /** The table as written (`''` for a table made in the editor). */
      markdown: { default: '', rendered: false }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-markdown-table]',
        getAttrs: element => {
          try {
            const parsed: unknown = JSON.parse(
              element.getAttribute('data-markdown-table') ?? ''
            );
            return parsed && typeof parsed === 'object' ? parsed : false;
          } catch {
            return false;
          }
        }
      }
    ];
  },

  renderHTML({ node }) {
    return ['div', { 'data-markdown-table': JSON.stringify(node.attrs) }];
  },

  addNodeView() {
    return ({ node, view, getPos, decorations }) =>
      new TableNodeView(node, view, getPos, decorations);
  }
});
