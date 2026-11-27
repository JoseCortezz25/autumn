import { replaceCellText } from '../model/markdown-table';
import type { MarkdownTable, TableAlignment } from '../model/markdown-table';

/**
 * The editable grid of a rendered GFM table, shared by the Live editors (the
 * CodeMirror table widget and the block editor's table node). Cells are
 * plain text only; typing never touches the note: a commit (Enter, Tab, blur)
 * hands the editor the whole table with the new cell value.
 */

/** A cell; row 0 is the header, row n is `rows[n - 1]`. */
export interface CellTarget {
  row: number;
  column: number;
}

export interface TableGridOptions {
  /** Plain cell text (no Markdown escaping) and column alignments. */
  table: MarkdownTable;
  /**
   * Writes `next` (one cell changed) as one undo step. Returns `true` when
   * a write happened, i.e. the editor rebuilds the grid and moves focus to
   * `focus` itself; `false` leaves the grid as it is.
   */
  commit: (next: MarkdownTable, focus: CellTarget | null) => boolean;
}

export interface TableGrid {
  dom: HTMLElement;
  /** Cells by row (header first) and column. */
  cells: HTMLElement[][];
}

/** Cell text; row 0 is the header, row n is `rows[n - 1]`. */
function cellValue(table: MarkdownTable, target: CellTarget): string {
  const cells = target.row === 0 ? table.header : table.rows[target.row - 1];
  return cells?.[target.column] ?? '';
}

/** Focuses `cell` with the caret at the end of its text. */
export function focusTableCell(cell: HTMLElement | undefined): void {
  if (!cell) {
    return;
  }
  cell.focus();
  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function alignmentClass(alignment: TableAlignment): string | null {
  return alignment ? `cm-lp-align-${alignment}` : null;
}

/** A table as an editable grid (`div.cm-lp-table > table`). */
export function createTableGrid(options: TableGridOptions): TableGrid {
  const model = options.table;
  const wrapper = document.createElement('div');
  wrapper.className = 'cm-lp-table';
  const table = document.createElement('table');
  const cells: HTMLElement[][] = [];

  const buildRow = (
    values: string[],
    tag: 'th' | 'td',
    rowIndex: number
  ): HTMLElement => {
    const row = document.createElement('tr');
    cells[rowIndex] = values.map((text, column) => {
      const cell = document.createElement(tag);
      cell.textContent = text;
      cell.contentEditable = 'true';
      cell.spellcheck = false;
      const align = alignmentClass(model.alignments[column] ?? null);
      if (align) {
        cell.classList.add(align);
      }
      row.append(cell);
      return cell;
    });
    return row;
  };

  const head = document.createElement('thead');
  head.append(buildRow(model.header, 'th', 0));
  const body = document.createElement('tbody');
  model.rows.forEach((values, index) => {
    body.append(buildRow(values, 'td', index + 1));
  });
  table.append(head, body);
  wrapper.append(table);

  let isWriting = false;

  /** Writes the cell when its text changed; true when a write happened. */
  const commit = (target: CellTarget, focus: CellTarget | null): boolean => {
    const cell = cells[target.row]?.[target.column];
    if (isWriting || !cell) {
      return false;
    }
    const text = cell.textContent ?? '';
    if (text === cellValue(model, target)) {
      return false;
    }
    const next = replaceCellText(model, target.row, target.column, text);
    isWriting = true;
    try {
      return options.commit(next, focus);
    } finally {
      isWriting = false;
    }
  };

  /** Commits, then moves focus unless the rebuild already restores it. */
  const finish = (target: CellTarget, focus: CellTarget | null) => {
    if (commit(target, focus)) {
      return;
    }
    if (focus) {
      focusTableCell(cells[focus.row]?.[focus.column]);
    } else {
      cells[target.row]?.[target.column]?.blur();
    }
  };

  const orderedCells: CellTarget[] = cells.flatMap((row, rowIndex) =>
    row.map((_cell, column) => ({ row: rowIndex, column }))
  );
  const neighbour = (target: CellTarget, backwards: boolean) => {
    const index = orderedCells.findIndex(
      item => item.row === target.row && item.column === target.column
    );
    return orderedCells[index + (backwards ? -1 : 1)] ?? null;
  };

  cells.forEach((row, rowIndex) => {
    row.forEach((cell, column) => {
      const target: CellTarget = { row: rowIndex, column };
      cell.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          cell.textContent = cellValue(model, target);
          cell.blur();
          return;
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          const below = cells[rowIndex + 1]?.[column];
          finish(target, below ? { row: rowIndex + 1, column } : null);
          return;
        }
        if (event.key === 'Tab') {
          const next = neighbour(target, event.shiftKey);
          // Past the first or last cell, Tab leaves the table as usual.
          if (!next) {
            return;
          }
          event.preventDefault();
          finish(target, next);
        }
      });
      cell.addEventListener('focusout', () => {
        commit(target, null);
      });
      cell.addEventListener('paste', event => {
        // Plain text only, on one line.
        event.preventDefault();
        const pasted = event.clipboardData?.getData('text/plain') ?? '';
        const text = pasted.replace(/\s*[\r\n]+\s*/g, ' ');
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) {
          return;
        }
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      });
    });
  });

  return { dom: wrapper, cells };
}
