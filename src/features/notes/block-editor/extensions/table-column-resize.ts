import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view';
import {
  MAX_TABLE_COLUMN_WIDTH,
  MIN_TABLE_COLUMN_WIDTH,
  clampTableColumnWidth,
  fitTableWidths,
  isAutoTableWidths,
  sameTableWidths
} from '../../model/table-widths';
import type { TableColumnWidth } from '../../model/table-widths';
import { tableColumnWidths } from '../markdown/block-markdown-renderer';
import { BLOCK_NODES } from './block-schema';
import { appendTableRowTransaction } from './table-rows';
import { fitTableToWidthTransaction } from './table-structure';

/**
 * Notion-style column widths for the block editor's tables. The widths are
 * the table node's `columnWidths` attribute, written to the note as the
 * `<!-- table-widths: … -->` line above the table (`model/table-widths.ts`).
 *
 * The table's node view draws the Live table box (`div.cm-lp-table > table
 * > tbody`) plus a `<colgroup>`: a table with widths gets a fixed layout,
 * each `<col>` its width, and the table the sum of them (wider than the
 * editor column, the box scrolls on its own). Widths are applied through
 * the CSSOM only (`style.width`): the CSP blocks style attributes. A table
 * without widths has no `<col>` and no inline style: the Live layout.
 *
 * Resizing is pointer only: near a column's right border a thin line and
 * the `col-resize` cursor show; dragging it resizes that column live
 * (at least `MIN_TABLE_COLUMN_WIDTH`), and the note is written once, on
 * release, as one undo step. The first resize of a table without widths
 * first freezes every column at its rendered width, so nothing else moves.
 * Escape during a drag cancels it; a double-click on the line sets the
 * column back to `auto`. The line is never focusable and never handles
 * keys or text: cells, the block handle and the toolbar work as before.
 *
 * Under the table, the add-row bar (Notion's simple table): a thin "+"
 * strip as wide as the table, shown while the pointer is over the table
 * (CSS), that appends an empty row and puts the caret in its first cell
 * (`table-rows.ts`, one undo step). A press on it never moves the caret
 * or the selection; only the click adds the row. It is pointer only (not
 * a Tab stop): Enter in the last row and Tab in the last cell add rows
 * from the keyboard (`table-node.ts`), and the tooltip says so. Its width
 * follows the table's through a `ResizeObserver` (CSSOM, as the widths).
 */

/** Pointer travel (px) before a press on the line becomes a drag. */
const DRAG_THRESHOLD_PX = 3;

/** How close (px) to a column border the pointer shows the line. */
const BORDER_HOVER_PX = 5;

/** Width (px) of the line's hit area (CSS `.block-editor__column-resize`). */
const HANDLE_WIDTH_PX = 9;

/**
 * The share (px) an `auto` column keeps in a table with widths: the table
 * is at least as wide as its fixed columns plus this per `auto` column, and
 * the `auto` columns share whatever is left of the editor column. Same
 * value as `--block-table-column` (block-editor.css), the narrowest a
 * column of a table without widths starts.
 */
const AUTO_COLUMN_WIDTH_PX = 160;

const TABLE_CLASS = 'cm-lp-table';
export const SIZED_TABLE_CLASS = 'cm-lp-table--sized';
const RESIZING_TABLE_CLASS = 'cm-lp-table--resizing';
export const COLUMN_RESIZE_CLASS = 'block-editor__column-resize';
const VISIBLE_HANDLE_CLASS = 'block-editor__column-resize--visible';
/** The line sits at the end of its hit area (the table's right edge). */
const END_HANDLE_CLASS = 'block-editor__column-resize--end';
export const ADD_ROW_CLASS = 'block-editor__table-add-row';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Same stroke as the `plus` icon of the Icon atom. */
const PLUS_ICON_PATH = 'M12 5v14M5 12h14';

/** Copy of the table's controls (`messages.ts`, through the runtime). */
export interface TableViewLabels {
  /** Tooltip / accessible name of a column's resize line. */
  columnResize: string;
  /** Accessible name of the add-row bar. */
  addRow: string;
  /** Tooltip of the add-row bar. */
  addRowTitle: string;
}

/** The add-row bar's "+" (decorative: the bar has its own name). */
function plusIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = doc.createElementNS(SVG_NAMESPACE, 'path');
  shape.setAttribute('d', PLUS_ICON_PATH);
  svg.append(shape);
  return svg;
}

/** Number of columns of a table node (its header row's cells). */
export function tableColumnCount(table: ProseMirrorNode): number {
  return table.firstChild?.childCount ?? 0;
}

/** The column widths of a table node, one per column. */
export function columnWidthsOf(table: ProseMirrorNode): TableColumnWidth[] {
  return tableColumnWidths(table, tableColumnCount(table));
}

/** A rendered width kept as written: whole pixels, within the comment's limits. */
function wholeWidth(width: number): number {
  return Math.min(MAX_TABLE_COLUMN_WIDTH, Math.max(1, Math.round(width)));
}

/**
 * Sets the column widths of the table at `position` (`null`: `auto`, extra
 * widths ignored, missing ones `auto`) as its own undo step. `null` when
 * there is no table there or its widths would not change. Every column
 * `auto` drops the widths (and the note's widths comment).
 */
export function tableColumnWidthsTransaction(
  state: EditorState,
  position: number,
  widths: ReadonlyArray<TableColumnWidth>
): Transaction | null {
  const table = state.doc.nodeAt(position);
  if (!table || table.type.name !== BLOCK_NODES.table) {
    return null;
  }
  const next = fitTableWidths(widths, tableColumnCount(table)).map(width =>
    width === null ? null : wholeWidth(width)
  );
  if (sameTableWidths(next, columnWidthsOf(table))) {
    return null;
  }
  return closeHistory(
    state.tr.setNodeMarkup(position, undefined, {
      ...table.attrs,
      columnWidths: isAutoTableWidths(next) ? null : next
    })
  );
}

/**
 * The widths a drag of `column`'s border starts from: every column at its
 * rendered width when the table has no widths yet (the first resize
 * freezes the layout), else the table's widths with the dragged column at
 * its rendered width when it is `auto`.
 */
export function dragStartWidths(
  widths: ReadonlyArray<TableColumnWidth>,
  rendered: ReadonlyArray<number>,
  column: number
): TableColumnWidth[] {
  if (isAutoTableWidths(widths)) {
    return rendered.map(wholeWidth);
  }
  return widths.map((width, index) =>
    index === column && width === null
      ? wholeWidth(rendered[index] ?? MIN_TABLE_COLUMN_WIDTH)
      : width
  );
}

/** `start` with `column` dragged by `delta` px (never below the minimum). */
export function draggedWidths(
  start: ReadonlyArray<TableColumnWidth>,
  column: number,
  delta: number
): TableColumnWidth[] {
  return start.map((width, index) =>
    index === column
      ? clampTableColumnWidth((width ?? MIN_TABLE_COLUMN_WIDTH) + delta)
      : width
  );
}

/** The width (px) of `element`'s content box: the column a table sits in. */
function contentWidth(element: HTMLElement | null): number {
  if (!element) {
    return 0;
  }
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  const padding =
    (Number.parseFloat(style?.paddingLeft ?? '') || 0) +
    (Number.parseFloat(style?.paddingRight ?? '') || 0);
  return Math.max(element.clientWidth - padding, 0);
}

/**
 * "Fit to width" (the table's block menu): widths that fill the column the
 * table at `position` sits in exactly, in proportion to its columns'
 * rendered widths, as one undo step. `false` when nothing was written.
 */
export function fitTableToWidth(view: EditorView, position: number): boolean {
  const box = view.nodeDOM(position);
  if (!(box instanceof HTMLElement)) {
    return false;
  }
  const header = box.querySelector('tbody')?.firstElementChild;
  const rendered = header
    ? [...header.children].map(cell => cell.getBoundingClientRect().width)
    : [];
  const transaction = fitTableToWidthTransaction(
    view.state,
    position,
    rendered,
    contentWidth(box.parentElement)
  );
  if (!transaction) {
    return false;
  }
  view.dispatch(transaction);
  return true;
}

interface ColumnDrag {
  pointerId: number;
  column: number;
  startX: number;
  start: TableColumnWidth[];
  widths: TableColumnWidth[];
  hasMoved: boolean;
}

/**
 * The table box with its `<colgroup>`, the column resize line and the
 * add-row bar.
 */
export class TableColumnsView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;

  private readonly table: HTMLTableElement;
  private readonly colgroup: HTMLTableColElement;
  private readonly handle: HTMLElement;
  private readonly addRowButton: HTMLButtonElement;
  private readonly tableResize: ResizeObserver | null;
  private node: ProseMirrorNode;
  private drag: ColumnDrag | null = null;
  private releaseDrag: (() => void) | null = null;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    labels: TableViewLabels
  ) {
    this.node = node;
    const doc = view.dom.ownerDocument;
    this.dom = doc.createElement('div');
    this.dom.className = TABLE_CLASS;
    this.table = doc.createElement('table');
    this.colgroup = doc.createElement('colgroup');
    this.contentDOM = doc.createElement('tbody');
    this.table.append(this.colgroup, this.contentDOM);
    this.handle = doc.createElement('span');
    this.handle.className = COLUMN_RESIZE_CLASS;
    this.handle.contentEditable = 'false';
    this.handle.title = labels.columnResize;
    this.handle.setAttribute('aria-label', labels.columnResize);
    this.addRowButton = doc.createElement('button');
    this.addRowButton.type = 'button';
    this.addRowButton.className = ADD_ROW_CLASS;
    this.addRowButton.contentEditable = 'false';
    this.addRowButton.tabIndex = -1;
    this.addRowButton.title = labels.addRowTitle;
    this.addRowButton.setAttribute('aria-label', labels.addRow);
    this.addRowButton.append(plusIcon(doc));
    this.dom.append(this.table, this.handle, this.addRowButton);
    this.applyWidths(columnWidthsOf(node));

    this.dom.addEventListener('pointermove', this.handleHover);
    this.dom.addEventListener('pointerleave', this.handleLeave);
    this.handle.addEventListener('pointerdown', this.handlePointerDown);
    this.handle.addEventListener('dblclick', this.handleDoubleClick);
    this.handle.addEventListener('click', this.swallow);
    this.addRowButton.addEventListener('mousedown', this.handleAddRowPress);
    this.addRowButton.addEventListener('click', this.handleAddRowClick);

    this.tableResize =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(this.fitAddRowWidth);
    this.tableResize?.observe(this.table);
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.node = node;
    if (!this.drag) {
      this.applyWidths(columnWidthsOf(node));
    }
    return true;
  }

  /** The line and the add-row bar handle their own events; ProseMirror never sees them. */
  stopEvent(event: Event): boolean {
    const { target } = event;
    return (
      target instanceof Node &&
      (this.handle.contains(target) || this.addRowButton.contains(target))
    );
  }

  /** Widths, the line, the add-row bar and the `<colgroup>` are this view's own DOM. */
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === 'selection') {
      return false;
    }
    const { target } = mutation;
    return (
      this.handle.contains(target) ||
      this.addRowButton.contains(target) ||
      this.colgroup.contains(target) ||
      (mutation.type === 'attributes' &&
        (target === this.dom || target === this.table))
    );
  }

  destroy(): void {
    this.releaseDrag?.();
    this.releaseDrag = null;
    this.drag = null;
    this.tableResize?.disconnect();
  }

  /** The add-row bar is as wide as the table (it scrolls with it). */
  private readonly fitAddRowWidth = () => {
    const width = this.table.offsetWidth;
    this.addRowButton.style.width = width > 0 ? `${width}px` : '';
  };

  /** A press on the add-row bar keeps the caret, the selection and the focus. */
  private readonly handleAddRowPress = (event: MouseEvent) => {
    event.preventDefault();
  };

  /** A click on the add-row bar: a new last row, caret in its first cell. */
  private readonly handleAddRowClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const position = this.getPos();
    if (!this.view.editable || this.drag || position === undefined) {
      return;
    }
    const transaction = appendTableRowTransaction(this.view.state, position, 0);
    if (!transaction) {
      return;
    }
    this.view.dispatch(transaction);
    this.view.focus();
  };

  /** Lays the table out with `widths` (no widths: the Live layout). */
  private applyWidths(widths: ReadonlyArray<TableColumnWidth>): void {
    const isSized = !isAutoTableWidths(widths);
    this.dom.classList.toggle(SIZED_TABLE_CLASS, isSized);
    if (!isSized) {
      this.colgroup.replaceChildren();
      this.table.style.removeProperty('width');
      return;
    }
    const doc = this.dom.ownerDocument;
    while (this.colgroup.children.length < widths.length) {
      this.colgroup.append(doc.createElement('col'));
    }
    while (this.colgroup.children.length > widths.length) {
      this.colgroup.lastElementChild?.remove();
    }
    let fixed = 0;
    let autoColumns = 0;
    widths.forEach((width, index) => {
      const col = this.colgroup.children[index];
      if (col instanceof HTMLElement) {
        col.style.width = width === null ? '' : `${width}px`;
      }
      if (width === null) {
        autoColumns += 1;
      } else {
        fixed += width;
      }
    });
    this.table.style.width =
      autoColumns === 0
        ? `${fixed}px`
        : `max(${fixed + autoColumns * AUTO_COLUMN_WIDTH_PX}px, 100%)`;
  }

  /** The header row's cells, one per column. */
  private headerCells(): HTMLElement[] {
    const row = this.contentDOM.firstElementChild;
    return row
      ? [...row.children].filter(
          (cell): cell is HTMLElement => cell instanceof HTMLElement
        )
      : [];
  }

  private renderedWidths(): number[] {
    return this.headerCells().map(cell => cell.getBoundingClientRect().width);
  }

  /** The column whose right border is near (`x`, `y`), if any. */
  private columnNear(x: number, y: number): number | null {
    const box = this.table.getBoundingClientRect();
    if (y < box.top || y > box.bottom) {
      return null;
    }
    let found: number | null = null;
    let distance = BORDER_HOVER_PX;
    this.headerCells().forEach((cell, column) => {
      const gap = Math.abs(x - cell.getBoundingClientRect().right);
      if (gap <= distance) {
        found = column;
        distance = gap;
      }
    });
    return found;
  }

  /** Puts the line on `column`'s right border, over the table's height. */
  private placeHandle(column: number): void {
    const cell = this.headerCells()[column];
    if (!cell) {
      this.hideHandle();
      return;
    }
    const box = this.dom.getBoundingClientRect();
    const table = this.table.getBoundingClientRect();
    const originX = box.left + this.dom.clientLeft - this.dom.scrollLeft;
    const originY = box.top + this.dom.clientTop - this.dom.scrollTop;
    const left = cell.getBoundingClientRect().right - originX;
    // The line never reaches past the table (no overflow to scroll to).
    const maxLeft = table.right - originX - HANDLE_WIDTH_PX;
    const handleLeft = left - HANDLE_WIDTH_PX / 2;
    this.handle.classList.toggle(END_HANDLE_CLASS, handleLeft > maxLeft);
    this.handle.style.left = `${Math.min(handleLeft, maxLeft)}px`;
    this.handle.style.top = `${table.top - originY}px`;
    this.handle.style.height = `${table.height}px`;
    this.handle.dataset.column = String(column);
    this.handle.classList.add(VISIBLE_HANDLE_CLASS);
  }

  private hideHandle(): void {
    this.handle.classList.remove(VISIBLE_HANDLE_CLASS);
    delete this.handle.dataset.column;
  }

  private readonly handleHover = (event: PointerEvent) => {
    if (this.drag) {
      return;
    }
    const column =
      this.view.editable && event.pointerType !== 'touch'
        ? this.columnNear(event.clientX, event.clientY)
        : null;
    if (column === null) {
      this.hideHandle();
    } else {
      this.placeHandle(column);
    }
  };

  private readonly handleLeave = () => {
    if (!this.drag) {
      this.hideHandle();
    }
  };

  private readonly swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly handlePointerDown = (event: PointerEvent) => {
    const column = Number(this.handle.dataset.column);
    if (
      event.button !== 0 ||
      !this.view.editable ||
      this.drag ||
      !Number.isInteger(column)
    ) {
      return;
    }
    // Keep the caret and the selection where they are.
    event.preventDefault();
    event.stopPropagation();
    const start = dragStartWidths(
      columnWidthsOf(this.node),
      this.renderedWidths(),
      column
    );
    this.drag = {
      pointerId: event.pointerId,
      column,
      startX: event.clientX,
      start,
      widths: start,
      hasMoved: false
    };
    try {
      this.handle.setPointerCapture(event.pointerId);
    } catch {
      // Not capturable (synthetic events): the document listeners still follow it.
    }
    const doc = this.dom.ownerDocument;
    const handleMove = (moveEvent: PointerEvent) => this.moveDrag(moveEvent);
    const handleUp = (upEvent: PointerEvent) => this.endDrag(upEvent, true);
    const handleCancel = (cancelEvent: PointerEvent) =>
      this.endDrag(cancelEvent, false);
    const handleKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        this.cancelDrag();
      }
    };
    doc.addEventListener('pointermove', handleMove);
    doc.addEventListener('pointerup', handleUp);
    doc.addEventListener('pointercancel', handleCancel);
    doc.addEventListener('keydown', handleKey, true);
    this.releaseDrag = () => {
      doc.removeEventListener('pointermove', handleMove);
      doc.removeEventListener('pointerup', handleUp);
      doc.removeEventListener('pointercancel', handleCancel);
      doc.removeEventListener('keydown', handleKey, true);
      try {
        if (this.handle.hasPointerCapture(event.pointerId)) {
          this.handle.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Never captured.
      }
    };
  };

  private moveDrag(event: PointerEvent): void {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const delta = event.clientX - drag.startX;
    if (!drag.hasMoved && Math.abs(delta) < DRAG_THRESHOLD_PX) {
      return;
    }
    if (!drag.hasMoved) {
      drag.hasMoved = true;
      this.dom.classList.add(RESIZING_TABLE_CLASS);
    }
    drag.widths = draggedWidths(drag.start, drag.column, delta);
    this.applyWidths(drag.widths);
    this.placeHandle(drag.column);
  }

  private stopDrag(): ColumnDrag | null {
    const { drag } = this;
    this.drag = null;
    this.releaseDrag?.();
    this.releaseDrag = null;
    this.dom.classList.remove(RESIZING_TABLE_CLASS);
    return drag;
  }

  /** Escape: the widths go back to the note's; nothing is written. */
  private cancelDrag(): void {
    const drag = this.stopDrag();
    if (drag) {
      this.applyWidths(columnWidthsOf(this.node));
      this.placeHandle(drag.column);
    }
  }

  private endDrag(event: PointerEvent, shouldCommit: boolean): void {
    if (!this.drag || event.pointerId !== this.drag.pointerId) {
      return;
    }
    const drag = this.stopDrag();
    if (!drag || !shouldCommit || !drag.hasMoved || !this.commit(drag.widths)) {
      this.applyWidths(columnWidthsOf(this.node));
    }
  }

  /** Writes `widths` as one undo step; `false` when nothing was written. */
  private commit(widths: ReadonlyArray<TableColumnWidth>): boolean {
    const position = this.getPos();
    if (position === undefined) {
      return false;
    }
    const transaction = tableColumnWidthsTransaction(
      this.view.state,
      position,
      widths
    );
    if (!transaction) {
      return false;
    }
    this.view.dispatch(transaction);
    return true;
  }

  /** A double-click on a column's line sets that column back to `auto`. */
  private readonly handleDoubleClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const column = Number(this.handle.dataset.column);
    if (!this.view.editable || this.drag || !Number.isInteger(column)) {
      return;
    }
    const widths = columnWidthsOf(this.node).map((width, index) =>
      index === column ? null : width
    );
    if (this.commit(widths)) {
      this.placeHandle(column);
    }
  };
}
