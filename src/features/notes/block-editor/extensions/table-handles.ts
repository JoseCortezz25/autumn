import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';
import { iconPath } from '@/shared/ui/atoms/icon';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { selectedBlock } from './block-handle';
import { BLOCK_NODES } from './block-schema';
import { createFixedOverlayProbe } from './fixed-overlay-offset';
import type { FixedOverlayProbe } from './fixed-overlay-offset';
import {
  TABLE_AXES,
  moveTableColumnTransaction,
  moveTableRowTransaction,
  tableNodeAt
} from './table-structure';
import type { TableAxis } from './table-structure';

/**
 * Notion's row and column handles for the block editor's tables. Hovering
 * a cell (or putting the caret in one) shows a small ⋮⋮ pill on the
 * table's left edge, centred on the cell's row, and one on its top edge,
 * centred on its column. Clicking a pill opens that row's or column's menu
 * (`runtime.onTableMenuRequest`, the React menu is placed under the pill);
 * while it is open the pill stays and the row or column is outlined.
 * Dragging a pill moves the row or column (a line shows where it lands,
 * Escape cancels; one undo step, `table-structure.ts`).
 *
 * From the keyboard, `TABLE_MENU_KEYS` open the menus of the cell holding
 * the caret; the pills are pointer only (`tabindex="-1"`, a press never
 * moves the caret or the focus). They live outside the editable DOM, next
 * to the block handle's host, placed with fixed coordinates (CSSOM only).
 */

/** Keys that open the row / column menu of the cell holding the caret. */
export const TABLE_MENU_KEYS = {
  row: 'Mod-Alt-r',
  column: 'Mod-Alt-c'
} as const satisfies Record<TableAxis, string>;

/** Copy of the pills (tooltips name the keys and the drag). */
export interface TableHandleLabels {
  row: string;
  rowTitle: string;
  /** `aria-keyshortcuts` of the row pill (`TABLE_MENU_KEYS.row`). */
  rowShortcut: string;
  column: string;
  columnTitle: string;
  columnShortcut: string;
}

/** A row or column whose menu is (to be) open. */
export interface TableLine {
  axis: TableAxis;
  /** Position before the table. */
  tablePosition: number;
  index: number;
}

/** What the React menu needs: the line, and the pill to place it under. */
export interface TableMenuRequest extends TableLine {
  anchor: HTMLElement;
}

interface TableHandlesState {
  menu: TableLine | null;
}

export const tableHandlesKey = new PluginKey<TableHandlesState>('tableHandles');

export const TABLE_HANDLE_CLASS = 'block-editor__table-handle';
const ROW_HANDLE_CLASS = 'block-editor__table-handle--row';
const COLUMN_HANDLE_CLASS = 'block-editor__table-handle--column';
export const TABLE_OUTLINE_CLASS = 'block-editor__table-outline';
const DROP_LINE_CLASS = 'block-editor__table-drop';
const DROP_LINE_COLUMN_CLASS = 'block-editor__table-drop--column';
/** On the root element while a row or column is dragged. */
const DRAGGING_ROOT_CLASS = 'block-editor-dragging';

/** Size of a pill (px): long side along the edge, short side across it. */
const PILL_LONG = 20;
const PILL_SHORT = 12;
/** How far outside the table (px) the pointer keeps its pills. */
const PILL_REACH = 20;
/** Pointer travel (px) that turns a press on a pill into a drag. */
const DRAG_THRESHOLD = 4;

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/* ------------------------------------------------------------------ */
/* Plugin state                                                        */
/* ------------------------------------------------------------------ */

function mappedLine(
  line: TableLine | null,
  transaction: Transaction
): TableLine | null {
  if (!line || !transaction.docChanged) {
    return line;
  }
  // Backward: a switch flipped in the menu rewrites the table node in
  // place, which counts as deleted forward. A table must still be there.
  const result = transaction.mapping.mapResult(line.tablePosition, -1);
  const table = result.deletedAcross
    ? null
    : tableNodeAt(transaction.doc, result.pos);
  if (!table) {
    return null;
  }
  const count =
    line.axis === TABLE_AXES.row
      ? table.childCount
      : (table.firstChild?.childCount ?? 0);
  return line.index < count ? { ...line, tablePosition: result.pos } : null;
}

function applyState(
  transaction: Transaction,
  value: TableHandlesState
): TableHandlesState {
  const meta = transaction.getMeta(tableHandlesKey) as
    Partial<TableHandlesState> | undefined;
  const next = { menu: mappedLine(value.menu, transaction) };
  return meta ? { ...next, ...meta } : next;
}

/** The row or column whose menu is open, if any. */
export function openTableMenuLine(state: EditorState): TableLine | null {
  return tableHandlesKey.getState(state)?.menu ?? null;
}

/* ------------------------------------------------------------------ */
/* Cells and geometry                                                  */
/* ------------------------------------------------------------------ */

interface CellHit {
  tablePosition: number;
  row: number;
  column: number;
}

/** The cell `$position` is in, as a table position, row and column. */
function cellHitAt($position: ResolvedPos): CellHit | null {
  // A cell is at least at depth 3: the document, its table, its row.
  for (let depth = $position.depth; depth >= 3; depth -= 1) {
    const node = $position.node(depth);
    if (
      node.type.name === BLOCK_NODES.tableHeader ||
      node.type.name === BLOCK_NODES.tableCell
    ) {
      return {
        tablePosition: $position.before(depth - 2),
        row: $position.index(depth - 2),
        column: $position.index(depth - 1)
      };
    }
  }
  return null;
}

/** The cell holding the selection's head (a cell selection's head cell). */
export function caretCellOf(state: EditorState): CellHit | null {
  const { selection } = state;
  if (selection instanceof CellSelection) {
    return cellHitAt(state.doc.resolve(selection.$headCell.pos + 1));
  }
  return cellHitAt(selection.$head);
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The table's box (`div.cm-lp-table`), its `<table>` and its row elements. */
interface TableDom {
  box: HTMLElement;
  table: HTMLElement;
  rows: HTMLElement[];
}

function tableDomAt(view: EditorView, position: number): TableDom | null {
  const box = view.nodeDOM(position);
  if (!(box instanceof HTMLElement)) {
    return null;
  }
  const table = box.querySelector('table');
  const body = table?.querySelector('tbody');
  if (!table || !body) {
    return null;
  }
  const rows = [...body.children].filter(
    (row): row is HTMLElement => row instanceof HTMLElement
  );
  return { box, table, rows };
}

function cellElement(dom: TableDom, row: number, column: number) {
  const cell = dom.rows[row]?.children[column];
  return cell instanceof HTMLElement ? cell : null;
}

/** `rect` clipped to the table box's visible width (a wide table scrolls in it). */
function clipped(rect: Box, box: Box): Box {
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: Math.max(rect.left, box.left),
    right: Math.min(rect.right, box.right)
  };
}

/** The screen box of a row or of a column (`index`) of a table. */
function lineBox(dom: TableDom, axis: TableAxis, index: number): Box | null {
  const box = dom.box.getBoundingClientRect();
  if (axis === TABLE_AXES.row) {
    const row = dom.rows[index];
    return row ? clipped(row.getBoundingClientRect(), box) : null;
  }
  const first = cellElement(dom, 0, index);
  const last = cellElement(dom, dom.rows.length - 1, index);
  if (!first || !last) {
    return null;
  }
  const top = first.getBoundingClientRect();
  const bottom = last.getBoundingClientRect();
  const line = clipped(
    {
      top: top.top,
      bottom: bottom.bottom,
      left: top.left,
      right: top.right
    },
    box
  );
  return line.right > line.left ? line : null;
}

function gripIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shape = doc.createElementNS(SVG_NAMESPACE, 'path');
  shape.setAttribute('d', iconPath('grip'));
  svg.append(shape);
  return svg;
}

/* ------------------------------------------------------------------ */
/* The view                                                            */
/* ------------------------------------------------------------------ */

interface PillDrag {
  axis: TableAxis;
  tablePosition: number;
  index: number;
  pointerId: number;
  startX: number;
  startY: number;
  isActive: boolean;
  /** Final index the row or column would land at (`null`: where it is). */
  target: number | null;
}

class TableHandlesView {
  private readonly pills: Record<TableAxis, HTMLButtonElement>;
  private readonly outline: HTMLElement;
  private readonly dropLine: HTMLElement;
  private readonly probe: FixedOverlayProbe;
  private readonly resizeObserver: ResizeObserver | null;
  /** The cell under the pointer. */
  private hovered: CellHit | null = null;
  /** The cell the pills are shown for (`null`: hidden). */
  private shown: CellHit | null = null;
  private pointer: { x: number; y: number } | null = null;
  private frame: number | null = null;
  private drag: PillDrag | null = null;
  private releaseDrag: (() => void) | null = null;
  /** The last press on a pill dragged (its click must not open the menu). */
  private wasDragged = false;

  constructor(
    private readonly view: EditorView,
    private readonly runtime: BlockEditorRuntime
  ) {
    const doc = view.dom.ownerDocument;
    this.pills = {
      row: this.createPill(doc, TABLE_AXES.row),
      column: this.createPill(doc, TABLE_AXES.column)
    };
    this.outline = doc.createElement('div');
    this.outline.className = TABLE_OUTLINE_CLASS;
    this.outline.hidden = true;
    this.outline.setAttribute('aria-hidden', 'true');
    this.dropLine = doc.createElement('div');
    this.dropLine.className = DROP_LINE_CLASS;
    this.dropLine.hidden = true;
    this.dropLine.setAttribute('aria-hidden', 'true');
    const parent = view.dom.parentElement ?? view.dom;
    parent.append(
      this.pills.row,
      this.pills.column,
      this.outline,
      this.dropLine
    );
    this.probe = createFixedOverlayProbe(parent);
    // The page can change width with the pointer still (full width, sidebar).
    this.resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(this.handleResize);
    this.resizeObserver?.observe(view.dom);
    view.dom.addEventListener('blur', this.handleBlur);
    doc.addEventListener('mousemove', this.handleMouseMove, true);
    doc.addEventListener('mouseout', this.handleMouseOut);
    doc.addEventListener('scroll', this.handleScroll, true);
    doc.defaultView?.addEventListener('resize', this.handleScroll);
  }

  private createPill(doc: Document, axis: TableAxis): HTMLButtonElement {
    const pill = doc.createElement('button');
    pill.type = 'button';
    pill.tabIndex = -1;
    pill.className = `${TABLE_HANDLE_CLASS} ${
      axis === TABLE_AXES.row ? ROW_HANDLE_CLASS : COLUMN_HANDLE_CLASS
    }`;
    pill.hidden = true;
    pill.dataset.axis = axis;
    pill.setAttribute('aria-haspopup', 'menu');
    pill.setAttribute('aria-expanded', 'false');
    pill.append(gripIcon(doc));
    // A press never moves the caret, the selection or the focus.
    pill.addEventListener('mousedown', event => event.preventDefault());
    pill.addEventListener('pointerdown', event =>
      this.handlePillPointerDown(axis, event)
    );
    pill.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      this.handlePillClick(axis);
    });
    return pill;
  }

  /** Labels, read at each render (the runtime's copy can change). */
  private label(axis: TableAxis): {
    name: string;
    title: string;
    shortcut: string;
  } {
    const labels = this.runtime.tableHandleLabels;
    return axis === TABLE_AXES.row
      ? {
          name: labels.row,
          title: labels.rowTitle,
          shortcut: labels.rowShortcut
        }
      : {
          name: labels.column,
          title: labels.columnTitle,
          shortcut: labels.columnShortcut
        };
  }

  pill(axis: TableAxis): HTMLButtonElement {
    return this.pills[axis];
  }

  /* -------------------------------- Hover ------------------------------- */

  private readonly handleMouseMove = (event: MouseEvent) => {
    if (this.drag) {
      return;
    }
    this.pointer = { x: event.clientX, y: event.clientY };
    const { target } = event;
    if (
      target instanceof Node &&
      (this.pills.row.contains(target) || this.pills.column.contains(target))
    ) {
      return;
    }
    this.hovered = this.cellUnder(target) ?? this.keptHover();
    this.schedule();
  };

  private readonly handleScroll = () => this.schedule();

  private readonly handleResize = () => this.schedule();

  /** The caret's pills hide once the focus is elsewhere. */
  private readonly handleBlur = () => this.schedule();

  /** The pointer left the window: the pills stop following it. */
  private readonly handleMouseOut = (event: MouseEvent) => {
    if (event.relatedTarget === null && !this.drag) {
      this.pointer = null;
      this.hovered = null;
      this.schedule();
    }
  };

  /** The cell `target` is in, when it is a cell of this editor's tables. */
  private cellUnder(target: EventTarget | null): CellHit | null {
    if (!(target instanceof Element) || !this.view.dom.contains(target)) {
      return null;
    }
    const cell = target.closest('td, th');
    if (!cell || !this.view.dom.contains(cell)) {
      return null;
    }
    try {
      const position = this.view.posAtDOM(cell, 0);
      return cellHitAt(this.view.state.doc.resolve(position));
    } catch {
      return null;
    }
  }

  /** The hovered cell stays while the pointer is just outside its table (on the way to a pill). */
  private keptHover(): CellHit | null {
    const { hovered, pointer } = this;
    const dom = hovered ? tableDomAt(this.view, hovered.tablePosition) : null;
    if (!hovered || !pointer || !dom) {
      return null;
    }
    const rect = dom.table.getBoundingClientRect();
    const isNear =
      pointer.x >= rect.left - PILL_REACH &&
      pointer.x <= rect.right &&
      pointer.y >= rect.top - PILL_REACH &&
      pointer.y <= rect.bottom;
    return isNear ? hovered : null;
  }

  private schedule(): void {
    if (this.frame !== null) {
      return;
    }
    const win = this.view.dom.ownerDocument.defaultView;
    if (!win) {
      this.render();
      return;
    }
    this.frame = win.requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
  }

  /* ------------------------------- Render ------------------------------- */

  update(previous: EditorState): void {
    // Positions may have moved: the pills follow the pointer again once it
    // moves (the caret's cell and an open menu's line still show them).
    if (this.view.state.doc !== previous.doc) {
      this.hovered = null;
    }
    this.render();
  }

  /** The cell the pills follow: the open menu's line, the hovered cell, or the caret's. */
  private target(): { cell: CellHit; menu: TableLine | null } | null {
    const { state } = this.view;
    if (!this.view.editable || selectedBlock(state) !== null) {
      return null;
    }
    const menu = openTableMenuLine(state);
    if (menu) {
      const cell =
        menu.axis === TABLE_AXES.row
          ? { tablePosition: menu.tablePosition, row: menu.index, column: 0 }
          : { tablePosition: menu.tablePosition, row: 0, column: menu.index };
      return { cell, menu };
    }
    if (this.drag) {
      return this.shown ? { cell: this.shown, menu: null } : null;
    }
    const caret = this.view.hasFocus() ? caretCellOf(state) : null;
    const cell = this.hovered ?? caret;
    return cell && tableNodeAt(state.doc, cell.tablePosition)
      ? { cell, menu: null }
      : null;
  }

  render(): void {
    const target = this.target();
    this.shown = target?.cell ?? null;
    const dom = target
      ? tableDomAt(this.view, target.cell.tablePosition)
      : null;
    if (!target || !dom) {
      this.hide();
      return;
    }
    const { cell, menu } = target;
    for (const axis of [TABLE_AXES.row, TABLE_AXES.column]) {
      const isShown = !menu || menu.axis === axis;
      const pill = this.pills[axis];
      const label = this.label(axis);
      pill.setAttribute('aria-label', label.name);
      pill.setAttribute('aria-keyshortcuts', label.shortcut);
      pill.title = label.title;
      pill.setAttribute('aria-expanded', String(menu?.axis === axis));
      const index = axis === TABLE_AXES.row ? cell.row : cell.column;
      if (!isShown || !this.place(pill, dom, axis, index)) {
        pill.hidden = true;
      }
    }
    if (menu) {
      this.placeOutline(dom, menu.axis, menu.index);
    } else {
      this.outline.hidden = true;
    }
  }

  private hide(): void {
    this.pills.row.hidden = true;
    this.pills.column.hidden = true;
    this.outline.hidden = true;
  }

  /** Puts `pill` on its edge of row / column `index`; `false` when out of sight. */
  private place(
    pill: HTMLElement,
    dom: TableDom,
    axis: TableAxis,
    index: number
  ): boolean {
    const box = dom.box.getBoundingClientRect();
    const table = dom.table.getBoundingClientRect();
    const offset = this.probe.offset();
    let top: number;
    let left: number;
    if (axis === TABLE_AXES.row) {
      const row = dom.rows[index];
      if (!row) {
        return false;
      }
      const rect = row.getBoundingClientRect();
      const edge = Math.max(table.left, box.left);
      top = (rect.top + rect.bottom) / 2 - PILL_LONG / 2;
      left = edge - PILL_SHORT / 2;
    } else {
      const cell = cellElement(dom, 0, index);
      if (!cell) {
        return false;
      }
      const rect = cell.getBoundingClientRect();
      const center = (rect.left + rect.right) / 2;
      if (center < box.left || center > box.right) {
        return false;
      }
      top = table.top - PILL_SHORT / 2;
      left = center - PILL_LONG / 2;
    }
    pill.style.top = `${Math.round(top - offset.top)}px`;
    pill.style.left = `${Math.round(left - offset.left)}px`;
    pill.hidden = false;
    return true;
  }

  private placeOutline(dom: TableDom, axis: TableAxis, index: number): void {
    const box = lineBox(dom, axis, index);
    if (!box) {
      this.outline.hidden = true;
      return;
    }
    const offset = this.probe.offset();
    const { style } = this.outline;
    style.top = `${Math.round(box.top - offset.top)}px`;
    style.left = `${Math.round(box.left - offset.left)}px`;
    style.width = `${Math.round(box.right - box.left)}px`;
    style.height = `${Math.round(box.bottom - box.top)}px`;
    this.outline.hidden = false;
  }

  /* -------------------------------- Menu -------------------------------- */

  /** Opens the menu of `line` (its pill shows and anchors it). */
  openMenu(line: TableLine): void {
    this.view.dispatch(
      this.view.state.tr.setMeta(tableHandlesKey, { menu: line })
    );
    this.render();
    const anchor = this.pills[line.axis];
    if (anchor.hidden) {
      this.view.dispatch(
        this.view.state.tr.setMeta(tableHandlesKey, { menu: null })
      );
      return;
    }
    this.runtime.onTableMenuRequest({ ...line, anchor });
  }

  private handlePillClick(axis: TableAxis): void {
    if (this.wasDragged) {
      this.wasDragged = false;
      return;
    }
    const cell = this.shown;
    if (!cell || !this.view.editable) {
      return;
    }
    if (openTableMenuLine(this.view.state)) {
      // A second click on the pill closes its menu, like the block handle.
      this.view.dispatch(
        this.view.state.tr.setMeta(tableHandlesKey, { menu: null })
      );
      this.runtime.onTableMenuRequest(null);
      return;
    }
    this.openMenu({
      axis,
      tablePosition: cell.tablePosition,
      index: axis === TABLE_AXES.row ? cell.row : cell.column
    });
  }

  /* -------------------------------- Drag -------------------------------- */

  private handlePillPointerDown(axis: TableAxis, event: PointerEvent): void {
    const cell = this.shown;
    if (
      event.button !== 0 ||
      !cell ||
      !this.view.editable ||
      openTableMenuLine(this.view.state)
    ) {
      return;
    }
    this.endDrag();
    this.wasDragged = false;
    this.drag = {
      axis,
      tablePosition: cell.tablePosition,
      index: axis === TABLE_AXES.row ? cell.row : cell.column,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      isActive: false,
      target: null
    };
    const doc = this.view.dom.ownerDocument;
    const handleMove = (moveEvent: PointerEvent) => this.moveDrag(moveEvent);
    const handleUp = (upEvent: PointerEvent) => {
      if (this.drag && upEvent.pointerId === this.drag.pointerId) {
        this.finishDrag();
      }
    };
    const handleCancel = () => this.endDrag();
    const handleKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape' && this.drag?.isActive) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        this.endDrag();
      }
    };
    doc.addEventListener('pointermove', handleMove, true);
    doc.addEventListener('pointerup', handleUp, true);
    doc.addEventListener('pointercancel', handleCancel, true);
    doc.addEventListener('keydown', handleKey, true);
    this.releaseDrag = () => {
      doc.removeEventListener('pointermove', handleMove, true);
      doc.removeEventListener('pointerup', handleUp, true);
      doc.removeEventListener('pointercancel', handleCancel, true);
      doc.removeEventListener('keydown', handleKey, true);
    };
  }

  private moveDrag(event: PointerEvent): void {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (
      !drag.isActive &&
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <
        DRAG_THRESHOLD
    ) {
      return;
    }
    if (!drag.isActive) {
      drag.isActive = true;
      this.wasDragged = true;
      this.view.dom.ownerDocument.documentElement.classList.add(
        DRAGGING_ROOT_CLASS
      );
    }
    event.preventDefault();
    const dom = tableDomAt(this.view, drag.tablePosition);
    const slot = dom
      ? dropSlot(dom, drag.axis, event.clientX, event.clientY)
      : null;
    if (!dom || !slot) {
      drag.target = null;
      this.dropLine.hidden = true;
      return;
    }
    const target = slot.gap > drag.index ? slot.gap - 1 : slot.gap;
    drag.target = target === drag.index ? null : target;
    this.placeDropLine(slot.line, drag.axis, drag.target !== null);
  }

  private placeDropLine(line: Box, axis: TableAxis, isShown: boolean): void {
    this.dropLine.classList.toggle(
      DROP_LINE_COLUMN_CLASS,
      axis === TABLE_AXES.column
    );
    const offset = this.probe.offset();
    const { style } = this.dropLine;
    style.top = `${Math.round(line.top - offset.top)}px`;
    style.left = `${Math.round(line.left - offset.left)}px`;
    style.width = `${Math.max(Math.round(line.right - line.left), 0)}px`;
    style.height = `${Math.max(Math.round(line.bottom - line.top), 0)}px`;
    this.dropLine.hidden = !isShown;
  }

  private finishDrag(): void {
    const drag = this.drag;
    this.endDrag();
    if (!drag?.isActive || drag.target === null) {
      return;
    }
    const transaction =
      drag.axis === TABLE_AXES.row
        ? moveTableRowTransaction(
            this.view.state,
            drag.tablePosition,
            drag.index,
            drag.target
          )
        : moveTableColumnTransaction(
            this.view.state,
            drag.tablePosition,
            drag.index,
            drag.target
          );
    if (transaction) {
      this.view.dispatch(transaction);
      this.view.focus();
    }
  }

  private endDrag(): void {
    this.releaseDrag?.();
    this.releaseDrag = null;
    this.drag = null;
    this.dropLine.hidden = true;
    this.view.dom.ownerDocument.documentElement.classList.remove(
      DRAGGING_ROOT_CLASS
    );
  }

  destroy(): void {
    this.endDrag();
    const doc = this.view.dom.ownerDocument;
    doc.removeEventListener('mousemove', this.handleMouseMove, true);
    doc.removeEventListener('mouseout', this.handleMouseOut);
    doc.removeEventListener('scroll', this.handleScroll, true);
    doc.defaultView?.removeEventListener('resize', this.handleScroll);
    this.view.dom.removeEventListener('blur', this.handleBlur);
    this.resizeObserver?.disconnect();
    if (this.frame !== null) {
      doc.defaultView?.cancelAnimationFrame(this.frame);
    }
    this.pills.row.remove();
    this.pills.column.remove();
    this.outline.remove();
    this.dropLine.remove();
    this.probe.destroy();
  }
}

/**
 * Where a dragged row (`y`) or column (`x`) would go: the gap before row /
 * column `gap` (`count`: after the last), and the line drawn there.
 */
function dropSlot(
  dom: TableDom,
  axis: TableAxis,
  x: number,
  y: number
): { gap: number; line: Box } | null {
  const table = dom.table.getBoundingClientRect();
  const box = dom.box.getBoundingClientRect();
  const rects =
    axis === TABLE_AXES.row
      ? dom.rows.map(row => row.getBoundingClientRect())
      : [...(dom.rows[0]?.children ?? [])].map(cell =>
          cell.getBoundingClientRect()
        );
  if (rects.length === 0) {
    return null;
  }
  const isRow = axis === TABLE_AXES.row;
  let gap = 0;
  rects.forEach(rect => {
    const middle = isRow
      ? (rect.top + rect.bottom) / 2
      : (rect.left + rect.right) / 2;
    if ((isRow ? y : x) > middle) {
      gap += 1;
    }
  });
  const edge = (index: number) => {
    const rect = rects[Math.min(index, rects.length - 1)];
    if (index >= rects.length) {
      return isRow ? rect.bottom : rect.right;
    }
    return isRow ? rect.top : rect.left;
  };
  const at = edge(gap);
  const line: Box = isRow
    ? {
        top: at - 1,
        bottom: at + 1,
        left: Math.max(table.left, box.left),
        right: Math.min(table.right, box.right)
      }
    : { top: table.top, bottom: table.bottom, left: at - 1, right: at + 1 };
  return { gap, line };
}

const views = new WeakMap<EditorView, TableHandlesView>();

/**
 * Opens the row or column menu of the cell holding the caret (the menu
 * keys); `false` when the caret is in no table cell.
 */
export function openTableMenuAtCaret(
  view: EditorView,
  axis: TableAxis
): boolean {
  const cell = caretCellOf(view.state);
  const handles = views.get(view);
  if (!cell || !handles || !view.editable) {
    return false;
  }
  handles.openMenu({
    axis,
    tablePosition: cell.tablePosition,
    index: axis === TABLE_AXES.row ? cell.row : cell.column
  });
  return true;
}

/** The menu closed: its pill and outline go back to following the pointer. */
export function closeTableMenu(view: EditorView): void {
  if (openTableMenuLine(view.state)) {
    view.dispatch(view.state.tr.setMeta(tableHandlesKey, { menu: null }));
  }
}

/** The pill of `axis` (tests and the menu's anchor). */
export function tableHandlePill(
  view: EditorView,
  axis: TableAxis
): HTMLButtonElement | null {
  return views.get(view)?.pill(axis) ?? null;
}

/** Whether `node` is a table (for callers holding a node). */
export function isTableNode(node: ProseMirrorNode): boolean {
  return node.type.name === BLOCK_NODES.table;
}

export const TableHandles = Extension.create<{ runtime: BlockEditorRuntime }>({
  name: 'tableHandles',

  // Before the formatting keys (1000), which swallow `Mod-Alt-c`.
  priority: 1055,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      [TABLE_MENU_KEYS.row]: () =>
        openTableMenuAtCaret(editor.view, TABLE_AXES.row),
      [TABLE_MENU_KEYS.column]: () =>
        openTableMenuAtCaret(editor.view, TABLE_AXES.column)
    };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    return [
      new Plugin<TableHandlesState>({
        key: tableHandlesKey,
        state: {
          init: () => ({ menu: null }),
          apply: applyState
        },
        view: view => {
          const handles = new TableHandlesView(view, runtime);
          views.set(view, handles);
          return {
            update: (_view, previous) => handles.update(previous),
            destroy: () => {
              handles.destroy();
              views.delete(view);
            }
          };
        }
      })
    ];
  }
});
