import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { tooltipSpaceOf } from '../../editor/tooltip-space';
import type { SpaceRect } from '../../editor/tooltip-space';
import {
  BLOCK_UNIT_KINDS,
  DROP_SIDES,
  LIST_ITEM_NAMES,
  blockUnitAt,
  caretUnit,
  childPosition,
  dropTargetsFor,
  isListNode,
  moveUnitTransaction
} from '../block-units';
import type { BlockUnit, DropTarget } from '../block-units';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';
import { isColumnNode, isColumnsNode } from './columns-node';
import { createFixedOverlayProbe } from './fixed-overlay-offset';
import type { FixedOverlayProbe } from './fixed-overlay-offset';
import { isToolbarVisible } from './selection-toolbar';

/**
 * The block handle, as in Notion: hovering a block (or the gutter at its
 * left) shows "+" and ⋮⋮ next to its first line; a list item has its own
 * handle. This plugin owns an empty host element that the `BlockHandle`
 * molecule fills (`runtime.onBlockHandleChange`), and the drag and drop:
 * pressing ⋮⋮ and moving the pointer drags the block, a line shows where it
 * will land, dropping moves it as one undo step with the same node object
 * (`moveUnitTransaction`), Escape cancels. Pointer events, not the HTML
 * drag and drop: the editor keeps the focus, nothing is serialized, and the
 * behavior is the same in WebKit and Chromium. The handle never takes focus
 * and is no Tab stop; `⇧F10` (or the menu key) opens the block menu of the
 * block at the caret.
 */

interface BlockHandleState {
  /** The block whose menu is open: selected, and its handle stays. */
  selected: number | null;
  /** The block being dragged (dimmed). */
  dragged: number | null;
}

type BlockHandleMeta = Partial<BlockHandleState>;

export const blockHandleKey = new PluginKey<BlockHandleState>('blockHandle');

const INITIAL_STATE: BlockHandleState = { selected: null, dragged: null };

export const BLOCK_HANDLE_HOST_CLASS = 'block-editor__handle-host';
const INDICATOR_CLASS = 'block-editor__drop-indicator';
const VERTICAL_INDICATOR_CLASS = 'block-editor__drop-indicator--vertical';
const GHOST_CLASS = 'block-editor__drag-ghost';
const SELECTED_CLASS = 'block-editor__block--selected';
const DRAGGED_CLASS = 'block-editor__block--dragged';
/** On the root element while a block is dragged (grabbing cursor, no text selection). */
const DRAGGING_ROOT_CLASS = 'block-editor-dragging';
/** The block menu's panel (it is the anchor's own menu, not one to avoid). */
export const BLOCK_MENU_CLASS = 'block-editor__block-menu';

/** Keys that open the block menu of the block at the caret (the context-menu keys). */
export const BLOCK_MENU_KEYS = ['Shift-F10', 'ContextMenu'] as const;

/** Size of the handle's buttons and gaps (px); `block-handle.css` draws them. */
export const HANDLE_SIZES = {
  buttonWidth: 20,
  buttonHeight: 24,
  compactButtonWidth: 18,
  gap: 2,
  /** Between the handle and the block's left edge. */
  offset: 4
} as const;

/** Pointer travel (px) that turns a press on ⋮⋮ into a drag. */
const DRAG_THRESHOLD = 4;
/** Distance (px) from the scroller's edge where a drag scrolls it. */
const AUTO_SCROLL_EDGE = 48;
/** Fastest auto-scroll step (px per frame). */
const AUTO_SCROLL_MAX = 18;
/** Slots whose lines are this close (px) count as one place; `x` picks the depth. */
const SLOT_GROUP_TOLERANCE = 4;
/** How far left of the text (px) the pointer still shows a block's handle. */
const GUTTER_REACH = 160;
/** Height (px) given to a first line that cannot be measured. */
const DEFAULT_LINE_HEIGHT = 26;
/** Width (px) of a block's edge where the pointer drops beside it (a new column). */
const SIDE_ZONE = 36;
/**
 * The left side zone starts this far (px) into the block: a drag that runs
 * down the text's left edge (from the handle in the gutter) reorders.
 */
const SIDE_ZONE_INSET = 6;
/** How far right of a block (px) its right side still takes a drop. */
const SIDE_REACH = 48;

/* ------------------------------------------------------------------ */
/* Plugin state                                                        */
/* ------------------------------------------------------------------ */

function mapped(position: number | null, transaction: Transaction) {
  if (position === null) {
    return null;
  }
  const result = transaction.mapping.mapResult(position, 1);
  return result.deleted ? null : result.pos;
}

function applyState(
  transaction: Transaction,
  value: BlockHandleState
): BlockHandleState {
  const meta = transaction.getMeta(blockHandleKey) as
    BlockHandleMeta | undefined;
  const next = transaction.docChanged
    ? {
        selected: mapped(value.selected, transaction),
        dragged: mapped(value.dragged, transaction)
      }
    : value;
  return meta ? { ...next, ...meta } : next;
}

function unitDecoration(
  doc: ProseMirrorNode,
  position: number | null,
  className: string
): Decoration | null {
  const node = position === null ? null : doc.nodeAt(position);
  return position !== null && node
    ? Decoration.node(position, position + node.nodeSize, { class: className })
    : null;
}

function decorationsOf(state: EditorState): DecorationSet {
  const value = blockHandleKey.getState(state) ?? INITIAL_STATE;
  const decorations = [
    unitDecoration(state.doc, value.selected, SELECTED_CLASS),
    unitDecoration(state.doc, value.dragged, DRAGGED_CLASS)
  ].filter((decoration): decoration is Decoration => decoration !== null);
  return decorations.length > 0
    ? DecorationSet.create(state.doc, decorations)
    : DecorationSet.empty;
}

/** The block whose menu is open (selected), if any. */
export function selectedBlock(state: EditorState): number | null {
  return blockHandleKey.getState(state)?.selected ?? null;
}

function setHandleState(view: EditorView, meta: BlockHandleMeta): void {
  view.dispatch(view.state.tr.setMeta(blockHandleKey, meta));
}

/**
 * Selects the block at `position` while its menu is open (its handle stays
 * where it is); `null` releases it.
 */
export function selectBlockForMenu(
  view: EditorView,
  position: number | null
): void {
  setHandleState(view, { selected: position });
}

/**
 * `transaction` with the block at `position` kept selected: for a change
 * that rewrites the block's own node in place (a table's header switches
 * while its block menu is open), which would otherwise release it.
 */
export function keepBlockSelected(
  transaction: Transaction,
  position: number
): Transaction {
  return transaction.setMeta(blockHandleKey, {
    selected: transaction.mapping.map(position, -1)
  });
}

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function rectOf(view: EditorView, position: number): DOMRect | null {
  const dom = view.nodeDOM(position);
  return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
}

function distanceTo(rect: Box, y: number): number {
  if (y < rect.top) {
    return rect.top - y;
  }
  return y > rect.bottom ? y - rect.bottom : 0;
}

interface ItemCandidate {
  position: number;
  depth: number;
}

function listItemsIn(node: ProseMirrorNode, position: number): ItemCandidate[] {
  const items: ItemCandidate[] = [];
  node.descendants((child, offset) => {
    if (LIST_ITEM_NAMES.has(child.type.name)) {
      items.push({ position: position + 1 + offset, depth: 0 });
    }
    return !child.isTextblock && !child.isAtom;
  });
  return items;
}

/** The child of `container` (content at `contentStart`) whose box holds `y`, or the nearest. */
function nearestChild(
  view: EditorView,
  container: ProseMirrorNode,
  contentStart: number,
  y: number
): { node: ProseMirrorNode; position: number } | null {
  let best: {
    node: ProseMirrorNode;
    position: number;
    distance: number;
  } | null = null;
  let position = contentStart;
  for (let index = 0; index < container.childCount; index += 1) {
    const node = container.child(index);
    const rect = rectOf(view, position);
    if (rect) {
      const distance = distanceTo(rect, y);
      if (best === null || distance < best.distance) {
        best = { node, position, distance };
      }
      if (distance === 0 || rect.top > y) {
        break;
      }
    }
    position += node.nodeSize;
  }
  return best ? { node: best.node, position: best.position } : null;
}

/** Whether the columns of a layout sit side by side (not stacked in a narrow pane). */
function isSideBySide(rects: ReadonlyArray<DOMRect | null>): boolean {
  const [first, second] = rects;
  return !first || !second || second.left >= first.right - 1;
}

/** Positions and boxes of a layout's columns. */
function columnBoxes(
  view: EditorView,
  layout: ProseMirrorNode,
  layoutPosition: number
): Array<{ node: ProseMirrorNode; position: number; rect: DOMRect | null }> {
  const boxes: Array<{
    node: ProseMirrorNode;
    position: number;
    rect: DOMRect | null;
  }> = [];
  let position = layoutPosition + 1;
  layout.forEach(column => {
    boxes.push({ node: column, position, rect: rectOf(view, position) });
    position += column.nodeSize;
  });
  return boxes;
}

/**
 * The column of a layout a pointer at (`x`, `y`) points at: the one under
 * `x` (the nearest across a gap; the first left of the layout, the last
 * right of it), or the one under `y` when the columns are stacked.
 */
function columnAtPoint(
  view: EditorView,
  layout: ProseMirrorNode,
  layoutPosition: number,
  x: number | undefined,
  y: number
): { node: ProseMirrorNode; position: number } | null {
  const boxes = columnBoxes(view, layout, layoutPosition);
  const measured = boxes.filter(box => box.rect !== null);
  if (measured.length === 0) {
    return boxes[0] ?? null;
  }
  const sideBySide = isSideBySide(boxes.map(box => box.rect));
  const distance = (rect: DOMRect) => {
    if (!sideBySide || x === undefined) {
      return distanceTo(rect, y);
    }
    return x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  };
  return measured.reduce((best, box) =>
    box.rect && best.rect && distance(box.rect) < distance(best.rect)
      ? box
      : best
  );
}

/**
 * The unit (top-level block, block in a column or list item) a pointer at
 * (`x`, `y`) points at: the top-level block whose box holds `y` (or the
 * nearest one); in a column layout, the column under `x`, then its block
 * under `y`; then the innermost list item in it holding `y`. A list is
 * never a unit of its own: its nearest item is.
 */
export function unitAtPoint(
  view: EditorView,
  y: number,
  x?: number
): number | null {
  const { doc } = view.state;
  let best = nearestChild(view, doc, 0, y);
  if (best && isColumnsNode(best.node)) {
    const column = columnAtPoint(view, best.node, best.position, x, y);
    best = column
      ? nearestChild(view, column.node, column.position + 1, y)
      : null;
  }
  if (!best) {
    return null;
  }
  const items = listItemsIn(best.node, best.position).map(item => ({
    ...item,
    depth: doc.resolve(item.position).depth,
    rect: rectOf(view, item.position)
  }));
  let found: { position: number; depth: number; distance: number } | null =
    null;
  for (const item of items) {
    if (!item.rect) {
      continue;
    }
    const distance = distanceTo(item.rect, y);
    const isBetter =
      found === null ||
      distance < found.distance ||
      (distance === found.distance && item.depth > found.depth);
    if (isBetter) {
      found = { position: item.position, depth: item.depth, distance };
    }
  }
  if (found && (found.distance === 0 || isListNode(best.node))) {
    return found.position;
  }
  return best.position;
}

/** Where the handle lines up: the unit's left edge (a list item's marker) and its first line. */
function unitAnchor(view: EditorView, position: number): Box | null {
  const unit = blockUnitAt(view.state.doc, position);
  const rect = unit ? rectOf(view, position) : null;
  if (!unit || !rect) {
    return null;
  }
  let { left } = rect;
  if (unit.kind === BLOCK_UNIT_KINDS.item) {
    left = rectOf(view, unit.parentPosition)?.left ?? left;
  }
  const line = firstLineOf(view, unit) ?? {
    top: rect.top,
    bottom:
      rect.top +
      Math.min(rect.height || DEFAULT_LINE_HEIGHT, DEFAULT_LINE_HEIGHT)
  };
  return { left, right: rect.right, top: line.top, bottom: line.bottom };
}

/** The first line of the unit's first text block, when it starts with text. */
function firstLineOf(
  view: EditorView,
  unit: BlockUnit
): { top: number; bottom: number } | null {
  let textblock: { node: ProseMirrorNode; position: number } | null = unit.node
    .isTextblock
    ? { node: unit.node, position: unit.position }
    : null;
  if (!textblock) {
    unit.node.descendants((child, offset) => {
      if (textblock === null && child.isTextblock) {
        textblock = { node: child, position: unit.position + 1 + offset };
      }
      return textblock === null;
    });
  }
  const found: { node: ProseMirrorNode; position: number } | null = textblock;
  if (!found) {
    return null;
  }
  const first = found.node.firstChild;
  if (first && first.type.name === BLOCK_NODES.image) {
    return null;
  }
  try {
    const coords = view.coordsAtPos(found.position + 1);
    return coords.bottom > coords.top
      ? { top: coords.top, bottom: coords.bottom }
      : null;
  } catch {
    return null;
  }
}

/** Where the handle may show: the editor's pane, below a sticky find bar. */
function handleSpace(view: EditorView): SpaceRect {
  const space = tooltipSpaceOf(view.dom);
  const findBar = view.dom
    .closest('.block-editor')
    ?.querySelector<HTMLElement>('.block-editor__find');
  if (findBar) {
    return {
      ...space,
      top: Math.max(space.top, findBar.getBoundingClientRect().bottom)
    };
  }
  return space;
}

/**
 * Where the handle of the unit at `position` may show: in a column after
 * the first (side by side), only in the gap left of its column.
 */
function unitHandleSpace(view: EditorView, position: number): SpaceRect {
  const space = handleSpace(view);
  const { doc } = view.state;
  const $position = doc.resolve(position);
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    if (!isColumnNode($position.node(depth))) {
      continue;
    }
    const columnPosition = $position.before(depth);
    const $column = doc.resolve(columnPosition);
    const index = $column.index();
    if (index === 0) {
      return space;
    }
    const previous = $column.parent.child(index - 1);
    const previousRect = rectOf(view, columnPosition - previous.nodeSize);
    const ownRect = rectOf(view, columnPosition);
    if (!previousRect || !ownRect || !isSideBySide([previousRect, ownRect])) {
      return space;
    }
    return { ...space, left: Math.max(space.left, previousRect.right) };
  }
  return space;
}

export interface HandlePlacement {
  top: number;
  left: number;
  width: number;
  height: number;
  /** Not enough room at the block's left: the buttons stack (⋮⋮ on top). */
  isCompact: boolean;
}

/**
 * The handle's box for a block whose left edge and first line are
 * `anchor`: side by side left of the block, centred on its first line;
 * stacked in a narrow gutter (kept inside `space`). `null` when the first
 * line is out of sight.
 */
export function handlePlacement(
  anchor: { left: number; top: number; bottom: number },
  space: SpaceRect
): HandlePlacement | null {
  const { buttonWidth, buttonHeight, compactButtonWidth, gap, offset } =
    HANDLE_SIZES;
  const center = (anchor.top + anchor.bottom) / 2;
  const top = center - buttonHeight / 2;
  const wideWidth = 2 * buttonWidth + gap;
  const isCompact = anchor.left - wideWidth - offset < space.left;
  const width = isCompact ? compactButtonWidth : wideWidth;
  const height = isCompact ? 2 * buttonHeight + gap : buttonHeight;
  if (top < space.top || top + buttonHeight > space.bottom) {
    return null;
  }
  const left = isCompact
    ? Math.max(space.left, anchor.left - compactButtonWidth - gap)
    : anchor.left - wideWidth - offset;
  return { top, left, width, height, isCompact };
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

/**
 * Floating UI the handle must never cover or show under: the selection
 * toolbar, the `⌘K` field, autocompletes, an image's size toolbar, the find
 * bar and any other open menu (callout pickers, database menus).
 */
function isHandleBlocked(view: EditorView, box: Box): boolean {
  if (isToolbarVisible(view, view.state)) {
    return true;
  }
  const root = view.dom.closest('.block-editor') ?? view.dom.parentElement;
  const ownerDocument = view.dom.ownerDocument;
  const menus = Array.from(
    ownerDocument.querySelectorAll<HTMLElement>('.ui-menu')
  );
  if (menus.some(menu => !menu.classList.contains(BLOCK_MENU_CLASS))) {
    return true;
  }
  const floating = Array.from(
    root?.querySelectorAll<HTMLElement>(
      [
        '.block-editor__link-host:not([hidden])',
        '.cm-tooltip:not([hidden])',
        '.cm-lp-image-frame--selected .cm-lp-image-toolbar',
        '.block-editor__find'
      ].join(', ')
    ) ?? []
  );
  if (floating.some(element => element.matches('.block-editor__link-host'))) {
    return true;
  }
  return floating.some(element =>
    overlaps(box, element.getBoundingClientRect())
  );
}

/* ------------------------------------------------------------------ */
/* Drop slots                                                          */
/* ------------------------------------------------------------------ */

/** A vertical drop line beside a block (a side drop) and where the pointer picks it. */
export interface SideLine {
  /** Viewport `x` of the line. */
  x: number;
  top: number;
  bottom: number;
  /** The pointer picks the line between these `x` (and between `top` and `bottom`). */
  zoneLeft: number;
  zoneRight: number;
}

export interface DropSlot extends DropTarget {
  /** Viewport `y` of the insertion line. */
  y: number;
  /** Where the line starts and ends. */
  left: number;
  right: number;
  /** Nesting depth of the container (0: top level). */
  depth: number;
  /**
   * The horizontal band where the pointer picks this slot: a column's gaps
   * (and lists) only from that column's share of the layout. Anywhere when
   * absent.
   */
  band?: { left: number; right: number };
  /** A side drop: its vertical line (`y`, `left`, `right` are its middle). */
  vertical?: SideLine;
}

/** The side drop whose zone holds the pointer, the closest line first. */
function pickSideSlot(
  slots: ReadonlyArray<DropSlot>,
  x: number,
  y: number
): DropSlot | null {
  let best: DropSlot | null = null;
  for (const slot of slots) {
    const line = slot.vertical;
    if (
      !line ||
      y < line.top ||
      y > line.bottom ||
      x < line.zoneLeft ||
      x > line.zoneRight
    ) {
      continue;
    }
    if (
      best?.vertical === undefined ||
      Math.abs(line.x - x) < Math.abs(best.vertical.x - x)
    ) {
      best = slot;
    }
  }
  return best;
}

/**
 * The slot a pointer at (`x`, `y`) drops into. `x` first: at the left or
 * right edge of a block, the side drop there (a vertical line); in a column
 * layout, only the gaps of the column under the pointer. Then the nearest
 * line; among lines at the same place (the end of a nested list and the gap
 * after its parent item), the deepest one starting left of the pointer.
 */
export function pickDropSlot(
  slots: ReadonlyArray<DropSlot>,
  x: number,
  y: number
): DropSlot | null {
  const side = pickSideSlot(slots, x, y);
  if (side) {
    return side;
  }
  const lines = slots.filter(slot => !slot.vertical);
  const inBand = lines.filter(
    slot => !slot.band || (x >= slot.band.left && x <= slot.band.right)
  );
  return pickLineSlot(inBand.length > 0 ? inBand : lines, x, y);
}

function pickLineSlot(
  slots: ReadonlyArray<DropSlot>,
  x: number,
  y: number
): DropSlot | null {
  let nearest: DropSlot | null = null;
  for (const slot of slots) {
    if (nearest === null || Math.abs(slot.y - y) < Math.abs(nearest.y - y)) {
      nearest = slot;
    }
  }
  if (!nearest) {
    return null;
  }
  const lineY = nearest.y;
  const group = slots.filter(
    slot => Math.abs(slot.y - lineY) <= SLOT_GROUP_TOLERANCE
  );
  const reachable = group.filter(slot => slot.left <= x);
  const pool = reachable.length > 0 ? reachable : group;
  return pool.reduce((best, slot) => {
    const isDeeper = slot.depth > best.depth;
    if (reachable.length > 0) {
      return isDeeper ? slot : best;
    }
    return slot.depth < best.depth ? slot : best;
  });
}

interface ColumnBand {
  /** Where the pointer picks the column's gaps: its share of the layout. */
  pick: { left: number; right: number };
  /** The gap left and right of the column (where a side line is drawn). */
  gapLeft: number;
  gapRight: number;
}

/**
 * Each column's horizontal band, by column position: from the middle of
 * the gap at its left to the middle of the gap at its right (unbounded
 * at the layout's edges, and for stacked columns).
 */
function columnBands(
  view: EditorView,
  doc: ProseMirrorNode
): Map<number, ColumnBand> {
  const bands = new Map<number, ColumnBand>();
  doc.forEach((layout, layoutPosition) => {
    if (!isColumnsNode(layout)) {
      return;
    }
    const boxes = columnBoxes(view, layout, layoutPosition);
    const sideBySide = isSideBySide(boxes.map(box => box.rect));
    boxes.forEach((box, index) => {
      const previous = boxes[index - 1]?.rect ?? null;
      const next = boxes[index + 1]?.rect ?? null;
      const rect = box.rect;
      if (!rect) {
        return;
      }
      const gapLeft =
        previous && sideBySide ? (previous.right + rect.left) / 2 : rect.left;
      const gapRight =
        next && sideBySide ? (rect.right + next.left) / 2 : rect.right;
      bands.set(box.position, {
        pick: {
          left: previous && sideBySide ? gapLeft : Number.NEGATIVE_INFINITY,
          right: next && sideBySide ? gapRight : Number.POSITIVE_INFINITY
        },
        gapLeft,
        gapRight
      });
    });
  });
  return bands;
}

/** The vertical line of a side drop next to the block whose box is `box`. */
function sideSlot(
  target: DropTarget,
  box: DOMRect,
  band: ColumnBand | undefined,
  viewRect: DOMRect
): DropSlot {
  const zone = Math.min(SIDE_ZONE, box.width / 4);
  const isLeft = target.side === DROP_SIDES.left;
  const x = isLeft
    ? band && band.gapLeft < box.left
      ? band.gapLeft
      : box.left
    : band && band.gapRight > box.right
      ? band.gapRight
      : Math.min(box.right, viewRect.right);
  const line: SideLine = {
    x,
    top: box.top,
    bottom: box.bottom,
    zoneLeft: isLeft
      ? band && band.gapLeft < box.left
        ? band.gapLeft
        : box.left + SIDE_ZONE_INSET
      : box.right - zone,
    zoneRight: isLeft
      ? box.left + zone
      : Math.max(box.right + SIDE_REACH, band?.gapRight ?? box.right)
  };
  return {
    ...target,
    y: (box.top + box.bottom) / 2,
    left: x,
    right: x,
    depth: 0,
    vertical: line
  };
}

/** Child positions of every container a drag can drop into (fixed while dragging). */
function containerChildren(
  doc: ProseMirrorNode,
  targets: ReadonlyArray<DropTarget>
): Map<number, number[]> {
  const children = new Map<number, number[]>();
  for (const target of targets) {
    if (children.has(target.container)) {
      continue;
    }
    const container =
      target.container === -1 ? doc : doc.nodeAt(target.container);
    if (!container) {
      continue;
    }
    const contentStart = target.container === -1 ? 0 : target.container + 1;
    const positions: number[] = [];
    let position = childPosition(container, contentStart, 0);
    container.forEach(child => {
      positions.push(position);
      position += child.nodeSize;
    });
    children.set(target.container, positions);
  }
  return children;
}

/* ------------------------------------------------------------------ */
/* The view: hover, placement, drag                                    */
/* ------------------------------------------------------------------ */

interface DragSession {
  unit: number;
  /** The document the drag started on (its gaps); any change cancels the drop. */
  doc: ProseMirrorNode | null;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  isActive: boolean;
  targets: DropTarget[];
  children: Map<number, number[]>;
  /** Whether a gap really moves the block (`moveUnitTransaction` accepts it). */
  validity: Map<string, boolean>;
  slot: DropSlot | null;
  ghost: HTMLElement | null;
  grabOffset: { x: number; y: number };
}

function slotKey(target: DropTarget): string {
  return `${target.container}:${target.index}:${target.side ?? ''}`;
}

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (
    let current = element.parentElement;
    current;
    current = current.parentElement
  ) {
    const { overflowY } = getComputedStyle(current);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return current;
    }
  }
  return null;
}

/** A copy of the unit's DOM, styled like the editor, that follows the pointer. */
function ghostOf(view: EditorView, unit: BlockUnit): HTMLElement | null {
  const dom = view.nodeDOM(unit.position);
  if (!(dom instanceof HTMLElement)) {
    return null;
  }
  const ghost = document.createElement('div');
  ghost.className = GHOST_CLASS;
  ghost.setAttribute('aria-hidden', 'true');
  const content = document.createElement('div');
  content.className = 'block-editor__content';
  let copy = dom.cloneNode(true) as HTMLElement;
  if (unit.kind === BLOCK_UNIT_KINDS.item) {
    const list = view.nodeDOM(unit.parentPosition);
    if (list instanceof HTMLElement) {
      const shell = list.cloneNode(false) as HTMLElement;
      shell.append(copy);
      copy = shell;
    }
  }
  for (const element of [copy, ...copy.querySelectorAll('[id]')]) {
    element.removeAttribute('id');
  }
  content.append(copy);
  ghost.append(content);
  ghost.style.width = `${Math.round(dom.getBoundingClientRect().width)}px`;
  return ghost;
}

class BlockHandleView {
  readonly host: HTMLElement;
  private readonly indicator: HTMLElement;
  private readonly probe: FixedOverlayProbe;
  private readonly resizeObserver: ResizeObserver | null;
  /** The unit under the pointer. */
  private hovered: number | null = null;
  /** The unit last reported to the runtime. */
  private shown: number | null = null;
  private pointer: { x: number; y: number } | null = null;
  private isOverHost = false;
  private frame: number | null = null;
  private drag: DragSession | null = null;
  private scrollFrame: number | null = null;
  /** The last press on ⋮⋮ dragged (its click must not open the menu). */
  wasDragged = false;

  private readonly handleMouseMove = (event: MouseEvent) => {
    if (this.drag) {
      return;
    }
    this.pointer = { x: event.clientX, y: event.clientY };
    // Over the handle itself: it stays on its block (but still hides when
    // a menu or toolbar shows).
    this.isOverHost =
      event.target instanceof Node &&
      this.host.contains(event.target) &&
      this.shown !== null;
    this.schedule();
  };

  private readonly handleMouseOut = (event: MouseEvent) => {
    if (event.relatedTarget === null && !this.drag) {
      this.pointer = null;
      this.schedule();
    }
  };

  private readonly handleScroll = () => {
    if (this.drag?.isActive) {
      this.updateDrag();
      return;
    }
    this.schedule();
  };

  /** A hidden handle stays hidden: text growing while typing resizes the page too. */
  private readonly handleResize = () => {
    if (this.shown !== null) {
      this.schedule();
    }
  };

  private readonly handlePointerMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (
      !drag.isActive &&
      Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= DRAG_THRESHOLD
    ) {
      this.beginDrag(drag);
    }
    if (drag.isActive) {
      event.preventDefault();
      this.updateDrag();
    }
  };

  private readonly handlePointerUp = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (drag.isActive) {
      event.preventDefault();
      this.drop(drag);
    }
    this.endDrag();
  };

  private readonly handlePointerCancel = () => this.endDrag();

  private readonly handleDragKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && this.drag?.isActive) {
      event.preventDefault();
      event.stopPropagation();
      this.endDrag();
    }
  };

  constructor(
    private readonly view: EditorView,
    private readonly runtime: BlockEditorRuntime
  ) {
    this.host = document.createElement('div');
    this.host.className = BLOCK_HANDLE_HOST_CLASS;
    this.host.hidden = true;
    // Pressing the handle never moves the focus or the text selection.
    this.host.addEventListener('mousedown', event => event.preventDefault());
    this.indicator = document.createElement('div');
    this.indicator.className = INDICATOR_CLASS;
    this.indicator.hidden = true;
    this.indicator.setAttribute('aria-hidden', 'true');
    const parent = view.dom.parentElement ?? view.dom;
    parent.append(this.host, this.indicator);
    this.probe = createFixedOverlayProbe(parent);
    // The page can change width with the pointer still (full width, sidebar).
    this.resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(this.handleResize);
    this.resizeObserver?.observe(view.dom);
    const { ownerDocument } = view.dom;
    ownerDocument.addEventListener('mousemove', this.handleMouseMove, true);
    ownerDocument.addEventListener('mouseout', this.handleMouseOut);
    ownerDocument.addEventListener('scroll', this.handleScroll, true);
    ownerDocument.defaultView?.addEventListener('resize', this.handleScroll);
  }

  /** Re-reads the hovered unit at the next frame. */
  private schedule(): void {
    if (this.frame !== null) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.hoverAt(this.pointer);
    });
  }

  private hoverAt(pointer: { x: number; y: number } | null): void {
    if (this.drag) {
      return;
    }
    if (!this.isOverHost || !pointer) {
      this.hovered = pointer ? this.unitUnder(pointer.x, pointer.y) : null;
    }
    this.render();
  }

  /** The unit next to the pointer, when it is over the text or its left gutter. */
  private unitUnder(x: number, y: number): number | null {
    const rect = this.view.dom.getBoundingClientRect();
    if (
      y < rect.top ||
      y > rect.bottom ||
      x > rect.right ||
      x < rect.left - GUTTER_REACH
    ) {
      return null;
    }
    const space = handleSpace(this.view);
    if (y < space.top || y > space.bottom || x < space.left) {
      return null;
    }
    return unitAtPoint(this.view, y, x);
  }

  /** Shows the handle for `position` (the block menu opened from the keyboard). */
  showAt(position: number): void {
    this.hovered = position;
    this.render();
  }

  /** Typing hides the handle until the pointer moves again. */
  hideWhileTyping(): void {
    if (selectedBlock(this.view.state) === null && !this.drag) {
      this.hovered = null;
      this.render();
    }
  }

  get unitPosition(): number | null {
    return this.shown;
  }

  update(previous: EditorState): void {
    if (this.view.state.doc !== previous.doc) {
      this.hovered = null;
    }
    this.render();
  }

  private render(): void {
    const { view } = this;
    const selected = selectedBlock(view.state);
    const position = view.editable ? (selected ?? this.hovered) : null;
    const unit =
      position === null ? null : blockUnitAt(view.state.doc, position);
    const next = unit ? position : null;
    if (next !== this.shown) {
      this.shown = next;
      this.host.hidden = next === null;
      this.runtime.onBlockHandleChange({ host: this.host, unitPosition: next });
    }
    if (next !== null) {
      this.place(next, selected !== null);
    }
  }

  private place(position: number, isLocked: boolean): void {
    const anchor = unitAnchor(this.view, position);
    const placement = anchor
      ? handlePlacement(anchor, unitHandleSpace(this.view, position))
      : null;
    const box = placement
      ? {
          top: placement.top,
          left: placement.left,
          bottom: placement.top + placement.height,
          right: placement.left + placement.width
        }
      : null;
    if (
      !placement ||
      !box ||
      this.drag?.isActive ||
      (!isLocked && isHandleBlocked(this.view, box))
    ) {
      this.host.style.visibility = 'hidden';
      return;
    }
    this.host.style.visibility = '';
    const offset = this.probe.offset();
    this.host.style.top = `${Math.round(placement.top - offset.top)}px`;
    this.host.style.left = `${Math.round(placement.left - offset.left)}px`;
    this.host.dataset.compact = String(placement.isCompact);
  }

  /* -------------------------------- Drag -------------------------------- */

  startDrag(event: PointerEvent): void {
    const unit = this.shown;
    if (unit === null || event.button !== 0 || !this.view.editable) {
      return;
    }
    this.endDrag();
    this.wasDragged = false;
    this.drag = {
      unit,
      doc: null,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      isActive: false,
      targets: [],
      children: new Map(),
      validity: new Map(),
      slot: null,
      ghost: null,
      grabOffset: { x: 0, y: 0 }
    };
    const { ownerDocument } = this.view.dom;
    ownerDocument.addEventListener('pointermove', this.handlePointerMove, true);
    ownerDocument.addEventListener('pointerup', this.handlePointerUp, true);
    ownerDocument.addEventListener(
      'pointercancel',
      this.handlePointerCancel,
      true
    );
    ownerDocument.addEventListener('keydown', this.handleDragKey, true);
    ownerDocument.defaultView?.addEventListener(
      'blur',
      this.handlePointerCancel
    );
  }

  private beginDrag(drag: DragSession): void {
    const { view } = this;
    const unit = blockUnitAt(view.state.doc, drag.unit);
    if (!unit) {
      this.endDrag();
      return;
    }
    drag.isActive = true;
    this.wasDragged = true;
    drag.doc = view.state.doc;
    drag.targets = dropTargetsFor(view.state.doc, drag.unit);
    drag.children = containerChildren(view.state.doc, drag.targets);
    const rect = rectOf(view, drag.unit);
    drag.grabOffset = rect
      ? { x: drag.startX - rect.left, y: drag.startY - rect.top }
      : { x: 0, y: 0 };
    drag.ghost = ghostOf(view, unit);
    if (drag.ghost) {
      (view.dom.parentElement ?? view.dom).append(drag.ghost);
    }
    view.dom.ownerDocument.documentElement.classList.add(DRAGGING_ROOT_CLASS);
    setHandleState(view, { dragged: drag.unit });
  }

  private slotsOf(drag: DragSession): DropSlot[] {
    const { view } = this;
    const { doc } = view.state;
    const viewRect = view.dom.getBoundingClientRect();
    const rects = new Map<number, DOMRect | null>();
    const rect = (position: number) => {
      if (!rects.has(position)) {
        rects.set(position, rectOf(view, position));
      }
      return rects.get(position) ?? null;
    };
    const bands = columnBands(view, doc);
    const bandOf = (position: number) => {
      const $position = doc.resolve(position);
      for (let depth = $position.depth; depth > 0; depth -= 1) {
        if (isColumnNode($position.node(depth))) {
          return bands.get($position.before(depth));
        }
      }
      return isColumnNode(doc.nodeAt(position) ?? doc)
        ? bands.get(position)
        : undefined;
    };
    const slots: DropSlot[] = [];
    for (const target of drag.targets) {
      const children = drag.children.get(target.container) ?? [];
      if (target.side) {
        const box = rect(children[target.index]);
        const band =
          target.container === -1 ? undefined : bandOf(target.container);
        if (box) {
          slots.push(sideSlot(target, box, band, viewRect));
        }
        continue;
      }
      const before = target.index > 0 ? rect(children[target.index - 1]) : null;
      const after =
        target.index < children.length ? rect(children[target.index]) : null;
      const y =
        before && after
          ? (before.bottom + after.top) / 2
          : (before?.bottom ?? after?.top);
      if (y === undefined) {
        continue;
      }
      const isTopLevel = target.container === -1;
      const containerRect = isTopLevel ? null : rect(target.container);
      const isColumn =
        !isTopLevel && isColumnNode(doc.nodeAt(target.container) ?? doc);
      const band = isTopLevel ? undefined : bandOf(target.container);
      slots.push({
        ...target,
        y,
        left: containerRect?.left ?? viewRect.left,
        right: isColumn
          ? (containerRect?.right ?? viewRect.right)
          : viewRect.right,
        depth: isTopLevel ? 0 : doc.resolve(target.container).depth + 1,
        ...(band ? { band: band.pick } : {})
      });
    }
    return slots;
  }

  private isValid(drag: DragSession, target: DropTarget): boolean {
    const key = slotKey(target);
    let isValid = drag.validity.get(key);
    if (isValid === undefined) {
      isValid =
        moveUnitTransaction(this.view.state, drag.unit, target) !== null;
      drag.validity.set(key, isValid);
    }
    return isValid;
  }

  private showIndicator(slot: DropSlot | null): void {
    const { indicator } = this;
    if (!slot) {
      indicator.hidden = true;
      return;
    }
    const offset = this.probe.offset();
    indicator.hidden = false;
    const line = slot.vertical;
    indicator.classList.toggle(VERTICAL_INDICATOR_CLASS, line !== undefined);
    if (line) {
      indicator.style.top = `${Math.round(line.top - offset.top)}px`;
      indicator.style.left = `${Math.round(line.x - 1 - offset.left)}px`;
      indicator.style.width = '';
      indicator.style.height = `${Math.max(0, Math.round(line.bottom - line.top))}px`;
      return;
    }
    indicator.style.height = '';
    indicator.style.top = `${Math.round(slot.y - 1 - offset.top)}px`;
    indicator.style.left = `${Math.round(slot.left - offset.left)}px`;
    indicator.style.width = `${Math.max(0, Math.round(slot.right - slot.left))}px`;
  }

  private updateDrag(): void {
    const drag = this.drag;
    if (!drag?.isActive) {
      return;
    }
    if (this.view.state.doc !== drag.doc) {
      this.endDrag();
      return;
    }
    if (drag.ghost) {
      const offset = this.probe.offset();
      const left = drag.x - drag.grabOffset.x - offset.left;
      const top = drag.y - drag.grabOffset.y - offset.top;
      drag.ghost.style.left = `${Math.round(left)}px`;
      drag.ghost.style.top = `${Math.round(top)}px`;
    }
    let slots = this.slotsOf(drag);
    let slot: DropSlot | null = null;
    while (slots.length > 0) {
      const picked = pickDropSlot(slots, drag.x, drag.y);
      if (!picked || this.isValid(drag, picked)) {
        slot = picked;
        break;
      }
      slots = slots.filter(candidate => candidate !== picked);
    }
    drag.slot = slot;
    this.showIndicator(slot);
    this.autoScroll(drag);
  }

  /** Scrolls the note while the pointer is near its top or bottom edge. */
  private autoScroll(drag: DragSession): void {
    const scroller = scrollParentOf(this.view.dom);
    if (!scroller || this.scrollFrame !== null) {
      return;
    }
    const space = tooltipSpaceOf(this.view.dom);
    const fromTop = drag.y - space.top;
    const fromBottom = space.bottom - drag.y;
    const speed =
      fromTop < AUTO_SCROLL_EDGE
        ? -AUTO_SCROLL_MAX * (1 - Math.max(0, fromTop) / AUTO_SCROLL_EDGE)
        : fromBottom < AUTO_SCROLL_EDGE
          ? AUTO_SCROLL_MAX * (1 - Math.max(0, fromBottom) / AUTO_SCROLL_EDGE)
          : 0;
    if (speed === 0) {
      return;
    }
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = null;
      if (this.drag !== drag || !drag.isActive) {
        return;
      }
      const before = scroller.scrollTop;
      scroller.scrollTop += speed;
      if (scroller.scrollTop !== before) {
        this.updateDrag();
      }
    });
  }

  private drop(drag: DragSession): void {
    const target = drag.slot;
    // The note changed while dragging (an external reload): the gaps are stale.
    const isCurrent = this.view.state.doc === drag.doc;
    // The drag is over: the dimmed block shows again before the move.
    setHandleState(this.view, { dragged: null });
    if (!target || !isCurrent) {
      return;
    }
    const transaction = moveUnitTransaction(this.view.state, drag.unit, {
      container: target.container,
      index: target.index,
      ...(target.side ? { side: target.side } : {})
    });
    if (transaction) {
      this.view.dispatch(transaction);
      this.view.focus();
    }
  }

  private endDrag(): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    this.drag = null;
    const { ownerDocument } = this.view.dom;
    ownerDocument.removeEventListener(
      'pointermove',
      this.handlePointerMove,
      true
    );
    ownerDocument.removeEventListener('pointerup', this.handlePointerUp, true);
    ownerDocument.removeEventListener(
      'pointercancel',
      this.handlePointerCancel,
      true
    );
    ownerDocument.removeEventListener('keydown', this.handleDragKey, true);
    ownerDocument.defaultView?.removeEventListener(
      'blur',
      this.handlePointerCancel
    );
    if (this.scrollFrame !== null) {
      cancelAnimationFrame(this.scrollFrame);
      this.scrollFrame = null;
    }
    drag.ghost?.remove();
    this.indicator.hidden = true;
    ownerDocument.documentElement.classList.remove(DRAGGING_ROOT_CLASS);
    if (drag.isActive) {
      if (blockHandleKey.getState(this.view.state)?.dragged !== null) {
        setHandleState(this.view, { dragged: null });
      }
      this.hovered = null;
      this.render();
    }
  }

  destroy(): void {
    this.endDrag();
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
    }
    const { ownerDocument } = this.view.dom;
    ownerDocument.removeEventListener('mousemove', this.handleMouseMove, true);
    ownerDocument.removeEventListener('mouseout', this.handleMouseOut);
    ownerDocument.removeEventListener('scroll', this.handleScroll, true);
    ownerDocument.defaultView?.removeEventListener('resize', this.handleScroll);
    this.resizeObserver?.disconnect();
    if (this.shown !== null) {
      this.runtime.onBlockHandleChange({ host: this.host, unitPosition: null });
    }
    this.probe.destroy();
    this.host.remove();
    this.indicator.remove();
  }
}

const views = new WeakMap<EditorView, BlockHandleView>();

/** The block the handle is shown for, if any. */
export function blockHandleUnit(view: EditorView): number | null {
  return views.get(view)?.unitPosition ?? null;
}

/** Shows the handle at the unit at `position` (before its menu opens from the keyboard). */
export function showBlockHandleAt(view: EditorView, position: number): void {
  views.get(view)?.showAt(position);
}

/** A press on ⋮⋮: dragging it moves the block (a press without moving is a click). */
export function startBlockDrag(view: EditorView, event: PointerEvent): void {
  views.get(view)?.startDrag(event);
}

/** Whether the last press on ⋮⋮ was a drag (then its click is not a click); resets it. */
export function consumeBlockDrag(view: EditorView): boolean {
  const handleView = views.get(view);
  const wasDragged = handleView?.wasDragged ?? false;
  if (handleView) {
    handleView.wasDragged = false;
  }
  return wasDragged;
}

export const BlockHandleExtension = Extension.create<{
  runtime: BlockEditorRuntime;
}>({
  name: 'blockHandle',

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    const { runtime } = this.options;
    const openMenu = () => {
      const unit = caretUnit(editor.state);
      if (!unit || !editor.isEditable) {
        return false;
      }
      runtime.onBlockMenuRequest(unit.position);
      return true;
    };
    return Object.fromEntries(BLOCK_MENU_KEYS.map(key => [key, openMenu]));
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    return [
      new Plugin<BlockHandleState>({
        key: blockHandleKey,
        state: {
          init: () => INITIAL_STATE,
          apply: applyState
        },
        props: {
          decorations: decorationsOf,
          handleDOMEvents: {
            keydown: view => {
              views.get(view)?.hideWhileTyping();
              return false;
            }
          }
        },
        view: view => {
          const handleView = new BlockHandleView(view, runtime);
          views.set(view, handleView);
          return {
            update: (_view, previous) => handleView.update(previous),
            destroy: () => {
              handleView.destroy();
              views.delete(view);
            }
          };
        }
      })
    ];
  }
});
