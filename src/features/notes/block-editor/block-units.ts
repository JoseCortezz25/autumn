import type { Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { BLOCK_NODES, LIST_NUMBERING } from './extensions/block-schema';
import { isColumnNode, isColumnsNode } from './extensions/columns-node';
import { currentSerialization } from './extensions/markdown-sync';
import { isSpacerNode } from './markdown/block-document';
import { MAX_COLUMNS, MIN_COLUMNS } from './markdown/column-layout';
import { BLOCK_KINDS, segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * Blocks as the block handle, its menu and drag and drop see them
 * ("units"): every top-level block, every block in a column, and every
 * list item at any depth (its nested items go with it). Moves reuse the
 * node objects themselves, so a moved block keeps its Markdown as written
 * (`markdown/block-source-map.ts` knows untouched blocks by identity, also
 * when they move in or out of a column): only the separators around it
 * change.
 */

export const BLOCK_UNIT_KINDS = {
  /** A top-level block, or a block in a column (its parent is the column). */
  block: 'block',
  /** A list item (bulleted, numbered or task), at any depth. */
  item: 'item'
} as const;

export type BlockUnitKind =
  (typeof BLOCK_UNIT_KINDS)[keyof typeof BLOCK_UNIT_KINDS];

export const LIST_ITEM_NAMES: ReadonlySet<string> = new Set([
  BLOCK_NODES.listItem,
  BLOCK_NODES.taskItem
]);

export const LIST_NAMES: ReadonlySet<string> = new Set([
  BLOCK_NODES.bulletList,
  BLOCK_NODES.orderedList,
  BLOCK_NODES.taskList
]);

/** A node and where it sits (what the line commands and units share). */
export interface PlacedNode {
  node: ProseMirrorNode;
  /** Position before the node. */
  position: number;
  /** The node holding it. */
  parent: ProseMirrorNode;
  /** Index of the node in `parent`. */
  index: number;
}

export interface BlockUnit extends PlacedNode {
  kind: BlockUnitKind;
  /** Position before `parent`; `-1` when it is the document. */
  parentPosition: number;
}

export function isListNode(node: ProseMirrorNode): boolean {
  return LIST_NAMES.has(node.type.name);
}

/** The unit starting at `position` (a top-level block or a list item), if any. */
export function blockUnitAt(
  doc: ProseMirrorNode,
  position: number
): BlockUnit | null {
  if (position < 0 || position >= doc.content.size) {
    return null;
  }
  const $position = doc.resolve(position);
  const node = $position.nodeAfter;
  if (!node) {
    return null;
  }
  if ($position.depth === 0) {
    return {
      kind: BLOCK_UNIT_KINDS.block,
      node,
      position,
      parent: doc,
      parentPosition: -1,
      index: $position.index(0)
    };
  }
  if (isColumnNode($position.parent)) {
    return {
      kind: BLOCK_UNIT_KINDS.block,
      node,
      position,
      parent: $position.parent,
      parentPosition: $position.before(),
      index: $position.index()
    };
  }
  if (!LIST_ITEM_NAMES.has(node.type.name)) {
    return null;
  }
  return {
    kind: BLOCK_UNIT_KINDS.item,
    node,
    position,
    parent: $position.parent,
    parentPosition: $position.before(),
    index: $position.index()
  };
}

/** Whether `unit` is a block in a column. */
export function isInColumn(unit: BlockUnit): boolean {
  return unit.kind === BLOCK_UNIT_KINDS.block && isColumnNode(unit.parent);
}

/** The layout holding the block in a column at `position`, if it is one. */
export function layoutPositionOf(
  doc: ProseMirrorNode,
  position: number
): number | null {
  const unit = blockUnitAt(doc, position);
  return unit && isInColumn(unit)
    ? doc.resolve(unit.parentPosition).before()
    : null;
}

/**
 * The unit holding the selection: its innermost list item, otherwise its
 * block in a column, otherwise its top-level block (a selected block is its
 * own unit).
 */
export function caretUnit(state: EditorState): BlockUnit | null {
  const { selection, doc } = state;
  if (selection instanceof NodeSelection) {
    const unit = blockUnitAt(doc, selection.from);
    if (unit) {
      return unit;
    }
  }
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (LIST_ITEM_NAMES.has($from.node(depth).type.name)) {
      return blockUnitAt(doc, $from.before(depth));
    }
  }
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (isColumnNode($from.node(depth))) {
      return depth < $from.depth
        ? blockUnitAt(doc, $from.before(depth + 1))
        : $from.nodeAfter
          ? blockUnitAt(doc, $from.pos)
          : null;
    }
  }
  if ($from.depth > 0) {
    return blockUnitAt(doc, $from.before(1));
  }
  return $from.nodeAfter ? blockUnitAt(doc, $from.pos) : null;
}

/* ------------------------------------------------------------------ */
/* Move up / down, duplicate, delete                                   */
/* ------------------------------------------------------------------ */

/**
 * Swaps `placed` with its sibling `direction` steps away (-1 above, 1
 * below): the same node objects, so both keep their Markdown as written.
 * Returns how far `placed` moved, or `null` at the edge of its parent.
 */
export function swapWithSibling(
  transaction: Transaction,
  placed: PlacedNode,
  direction: -1 | 1
): number | null {
  const target = placed.index + direction;
  if (target < 0 || target >= placed.parent.childCount) {
    return null;
  }
  const sibling = placed.parent.child(target);
  if (direction < 0) {
    const start = placed.position - sibling.nodeSize;
    transaction.replaceWith(start, placed.position + placed.node.nodeSize, [
      placed.node,
      sibling
    ]);
    return -sibling.nodeSize;
  }
  const end = placed.position + placed.node.nodeSize + sibling.nodeSize;
  transaction.replaceWith(placed.position, end, [sibling, placed.node]);
  return sibling.nodeSize;
}

/** Inserts a copy of `placed` right after it (a new node: it is written again, as written). */
export function insertCopyAfter(
  transaction: Transaction,
  placed: PlacedNode
): void {
  const copy = placed.node.type.create(
    placed.node.attrs,
    placed.node.content,
    placed.node.marks
  );
  transaction.insert(placed.position + placed.node.nodeSize, copy);
}

function contentOf(node: ProseMirrorNode): ProseMirrorNode[] {
  const children: ProseMirrorNode[] = [];
  node.forEach(child => {
    children.push(child);
  });
  return children;
}

/**
 * Removes the column at `position` from its layout; when one column is
 * left, its blocks go back to the top level in place of the layout.
 */
export function removeColumn(transaction: Transaction, position: number): void {
  const $column = transaction.doc.resolve(position);
  const layout = $column.parent;
  const column = $column.nodeAfter;
  if (!column || !isColumnsNode(layout)) {
    return;
  }
  if (layout.childCount > MIN_COLUMNS) {
    transaction.delete(position, position + column.nodeSize);
    return;
  }
  const layoutPosition = $column.before();
  const remaining = contentOf(layout).filter(other => other !== column);
  transaction.replaceWith(
    layoutPosition,
    layoutPosition + layout.nodeSize,
    remaining.flatMap(contentOf)
  );
}

/**
 * Deletes `placed`: the only block of the note becomes an empty line, the
 * last item of a list takes the list with it, and the last block of a
 * column takes the column with it (a layout left with one column is
 * unwrapped).
 */
export function deletePlaced(
  transaction: Transaction,
  placed: PlacedNode
): void {
  const { doc } = transaction;
  if (placed.parent === doc && doc.childCount === 1) {
    const paragraph = doc.type.schema.nodes[BLOCK_NODES.paragraph];
    transaction.replaceWith(
      placed.position,
      placed.position + placed.node.nodeSize,
      paragraph.create()
    );
    return;
  }
  if (isColumnNode(placed.parent) && placed.parent.childCount === 1) {
    removeColumn(transaction, doc.resolve(placed.position).before());
    return;
  }
  if (
    placed.parent.childCount === 1 &&
    LIST_ITEM_NAMES.has(placed.node.type.name)
  ) {
    const $placed = doc.resolve(placed.position);
    const list = $placed.parent;
    const $list = doc.resolve($placed.before());
    if (isColumnNode($list.parent) && $list.parent.childCount === 1) {
      removeColumn(transaction, $list.before());
      return;
    }
    transaction.delete($placed.before(), $placed.before() + list.nodeSize);
    return;
  }
  transaction.delete(placed.position, placed.position + placed.node.nodeSize);
}

/**
 * A selection inside the node at `position`: the start of its first text
 * block, or the node itself when it holds no text (a table, a divider, an
 * embed).
 */
export function selectionInside(
  doc: ProseMirrorNode,
  position: number
): Selection {
  const node = doc.nodeAt(position);
  if (!node) {
    return Selection.near(doc.resolve(Math.min(position, doc.content.size)));
  }
  const end = position + node.nodeSize;
  if (!node.isAtom) {
    const inside = Selection.findFrom(doc.resolve(position + 1), 1, true);
    if (inside && inside.from < end) {
      return inside;
    }
  }
  return NodeSelection.isSelectable(node)
    ? NodeSelection.create(doc, position)
    : Selection.near(doc.resolve(position));
}

/** `-1` (up) or `1` (down) for the block menu's move entries. */
export type UnitDirection = -1 | 1;

/** Moves the unit at `position` one step; `null` at the edge of its parent. */
export function moveUnitStepTransaction(
  state: EditorState,
  position: number,
  direction: UnitDirection
): Transaction | null {
  const unit = blockUnitAt(state.doc, position);
  if (!unit) {
    return null;
  }
  const transaction = state.tr;
  closeHistory(transaction);
  const delta = swapWithSibling(transaction, unit, direction);
  if (delta === null) {
    return null;
  }
  return transaction
    .setSelection(selectionInside(transaction.doc, position + delta))
    .scrollIntoView();
}

/** Duplicates the unit at `position`; the selection goes into the copy. */
export function duplicateUnitTransaction(
  state: EditorState,
  position: number
): Transaction | null {
  const unit = blockUnitAt(state.doc, position);
  if (!unit) {
    return null;
  }
  const transaction = state.tr;
  closeHistory(transaction);
  insertCopyAfter(transaction, unit);
  return transaction
    .setSelection(
      selectionInside(transaction.doc, position + unit.node.nodeSize)
    )
    .scrollIntoView();
}

/** Deletes the unit at `position`; the caret goes where it was. */
export function deleteUnitTransaction(
  state: EditorState,
  position: number
): Transaction | null {
  const unit = blockUnitAt(state.doc, position);
  if (!unit) {
    return null;
  }
  const transaction = state.tr;
  closeHistory(transaction);
  deletePlaced(transaction, unit);
  const at = Math.min(
    transaction.mapping.map(position),
    transaction.doc.content.size
  );
  return transaction
    .setSelection(Selection.near(transaction.doc.resolve(at), 1))
    .scrollIntoView();
}

/* ------------------------------------------------------------------ */
/* Inserting a block next to a unit (the "+" button)                   */
/* ------------------------------------------------------------------ */

export const INSERT_SIDES = { above: 'above', below: 'below' } as const;

export type InsertSide = (typeof INSERT_SIDES)[keyof typeof INSERT_SIDES];

export interface InsertedBlock {
  transaction: Transaction;
  /**
   * Content start of the empty top-level paragraph the caret is in (where
   * the `/` menu opens); `null` for a new list item.
   */
  lineStart: number | null;
}

function itemTypeOf(list: ProseMirrorNode): NodeType {
  const { nodes } = list.type.schema;
  return list.type.name === BLOCK_NODES.taskList
    ? nodes[BLOCK_NODES.taskItem]
    : nodes[BLOCK_NODES.listItem];
}

/**
 * An empty block next to the unit at `position` (`below` it, or `above`):
 * an empty paragraph next to a top-level block (an empty line is used as
 * it is), an empty item of the same list next to a list item. The caret
 * goes into it.
 */
export function insertBlockNextTo(
  state: EditorState,
  position: number,
  side: InsertSide
): InsertedBlock | null {
  const unit = blockUnitAt(state.doc, position);
  if (!unit) {
    return null;
  }
  const { schema } = state;
  const paragraph = schema.nodes[BLOCK_NODES.paragraph];
  const transaction = state.tr;
  if (unit.kind === BLOCK_UNIT_KINDS.block && isSpacerNode(unit.node)) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, position + 1)
    );
    return { transaction, lineStart: position + 1 };
  }
  closeHistory(transaction);
  const at =
    side === INSERT_SIDES.above ? position : position + unit.node.nodeSize;
  if (unit.kind === BLOCK_UNIT_KINDS.block) {
    transaction.insert(at, paragraph.create());
    transaction.setSelection(TextSelection.create(transaction.doc, at + 1));
    return { transaction: transaction.scrollIntoView(), lineStart: at + 1 };
  }
  const itemType = itemTypeOf(unit.parent);
  const item = itemType.create(
    itemType.name === BLOCK_NODES.taskItem ? { checked: false } : null,
    paragraph.create()
  );
  transaction.insert(at, item);
  // Inside the item's paragraph.
  transaction.setSelection(TextSelection.create(transaction.doc, at + 2));
  return { transaction: transaction.scrollIntoView(), lineStart: null };
}

/* ------------------------------------------------------------------ */
/* Drag and drop                                                       */
/* ------------------------------------------------------------------ */

export const DROP_SIDES = { left: 'left', right: 'right' } as const;

export type DropSide = (typeof DROP_SIDES)[keyof typeof DROP_SIDES];

/**
 * Where a dragged unit can go: a gap between the children of a container
 * (the document, a list or a column), or the side of a block (`side`): the
 * unit becomes a column next to it.
 */
export interface DropTarget {
  /**
   * Position before the receiving list or column; `-1` for the document
   * (top level).
   */
  container: number;
  /**
   * The gap: before child `index` of the container (`childCount`: at the
   * end). With `side`: the block the unit goes next to.
   */
  index: number;
  /**
   * Next to block `index`, as a new column on that side: a 2-column layout
   * for a top-level block, one more column of its layout for a block in a
   * column.
   */
  side?: DropSide;
}

/**
 * Lists that the block editor would read back as one list when only a blank
 * line separates them (same list kind and marker/delimiter). Task lists and
 * bullet lists split into separate runs on read, so they have distinct
 * families.
 */
function listFamily(list: ProseMirrorNode): string {
  if (list.type.name === BLOCK_NODES.orderedList) {
    const delimiter: unknown = list.attrs.delimiter;
    return `ordered${typeof delimiter === 'string' ? delimiter : '.'}`;
  }
  const marker: unknown = list.attrs.marker;
  const bullet = typeof marker === 'string' ? marker : '-';
  return list.type.name === BLOCK_NODES.taskList
    ? `task${bullet}`
    : `bullet${bullet}`;
}

/** Position of child `index` of the node whose content starts at `contentStart`. */
export function childPosition(
  parent: ProseMirrorNode,
  contentStart: number,
  index: number
): number {
  let position = contentStart;
  for (let at = 0; at < index && at < parent.childCount; at += 1) {
    position += parent.child(at).nodeSize;
  }
  return position;
}

function isInside(unit: BlockUnit, position: number): boolean {
  return (
    position >= unit.position && position < unit.position + unit.node.nodeSize
  );
}

/**
 * The gaps of a container of blocks (the document or a column) the unit
 * can go to: every gap for a block (except its own place), and for a list
 * item every gap not next to a list Markdown would join it with.
 */
function blockGaps(
  container: ProseMirrorNode,
  containerPosition: number,
  unit: BlockUnit,
  family: string | null
): DropTarget[] {
  const targets: DropTarget[] = [];
  const isOwnContainer =
    unit.kind === BLOCK_UNIT_KINDS.block &&
    (containerPosition === -1
      ? unit.parent === container && unit.parentPosition === -1
      : unit.parentPosition === containerPosition);
  for (let index = 0; index <= container.childCount; index += 1) {
    if (family === null) {
      if (
        !isOwnContainer ||
        (index !== unit.index && index !== unit.index + 1)
      ) {
        targets.push({ container: containerPosition, index });
      }
      continue;
    }
    const before = index > 0 ? container.child(index - 1) : null;
    const after = index < container.childCount ? container.child(index) : null;
    const joins = (node: ProseMirrorNode | null) =>
      node !== null && isListNode(node) && listFamily(node) === family;
    if (!joins(before) && !joins(after)) {
      targets.push({ container: containerPosition, index });
    }
  }
  return targets;
}

/**
 * The side targets of a layout's blocks: a new column left or right of the
 * block's column, while the layout keeps at most 5 columns. Sides that would
 * leave the note as it is (next to the unit's own column, when it is alone
 * there) are left out.
 */
function layoutSides(
  doc: ProseMirrorNode,
  layout: ProseMirrorNode,
  layoutPosition: number,
  unit: BlockUnit
): DropTarget[] {
  const isFromLayout =
    isInColumn(unit) &&
    doc.resolve(unit.parentPosition).before() === layoutPosition;
  const ownColumn =
    isFromLayout && unit.parent.childCount === 1 ? unit.parentPosition : null;
  const count = layout.childCount - (ownColumn === null ? 0 : 1);
  if (count >= MAX_COLUMNS) {
    return [];
  }
  const positions: number[] = [];
  let columnPosition = layoutPosition + 1;
  layout.forEach(column => {
    positions.push(columnPosition);
    columnPosition += column.nodeSize;
  });
  const targets: DropTarget[] = [];
  layout.forEach((column, _offset, columnIndex) => {
    const container = positions[columnIndex];
    const isLeftOfOwn =
      ownColumn !== null && positions[columnIndex - 1] === ownColumn;
    const isRightOfOwn =
      ownColumn !== null && positions[columnIndex + 1] === ownColumn;
    column.forEach((child, _childOffset, index) => {
      if (child === unit.node || isSpacerNode(child)) {
        return;
      }
      if (!isLeftOfOwn) {
        targets.push({ container, index, side: DROP_SIDES.left });
      }
      if (!isRightOfOwn) {
        targets.push({ container, index, side: DROP_SIDES.right });
      }
    });
  });
  return targets;
}

/**
 * Every place the unit at `position` can be dropped, in document order:
 * - a block (top-level or in a column) goes between top-level blocks,
 *   between the blocks of any column, or between two items of a list at the
 *   top level or in a column (the list is split around it; an empty line or
 *   a list never splits a list);
 * - a list item goes into any list (at any depth, not inside itself), or to
 *   the top level or a column as a list of its own, except right next to a
 *   list Markdown would join it with (that list's own gaps are offered);
 * - both go to the left or right of a block: next to a top-level block they
 *   make a 2-column layout, next to a block in a column they add a column
 *   (up to 5);
 * - a whole layout only moves between top-level blocks: layouts never nest.
 * Gaps that would leave the note as it is are left out.
 */
export function dropTargetsFor(
  doc: ProseMirrorNode,
  position: number
): DropTarget[] {
  const unit = blockUnitAt(doc, position);
  if (!unit) {
    return [];
  }
  const isItem = unit.kind === BLOCK_UNIT_KINDS.item;
  const isLayout = isColumnsNode(unit.node);
  const family = isItem ? listFamily(unit.parent) : null;
  const targets = blockGaps(doc, -1, unit, family);
  if (isLayout) {
    return targets;
  }
  const canSplitLists =
    !isItem && !isSpacerNode(unit.node) && !isListNode(unit.node);
  doc.forEach((top, topPosition) => {
    if (!isColumnsNode(top)) {
      if (top !== unit.node && !isSpacerNode(top)) {
        const index = doc.resolve(topPosition).index(0);
        targets.push(
          { container: -1, index, side: DROP_SIDES.left },
          { container: -1, index, side: DROP_SIDES.right }
        );
      }
      return;
    }
    let columnPosition = topPosition + 1;
    top.forEach(column => {
      targets.push(...blockGaps(column, columnPosition, unit, family));
      columnPosition += column.nodeSize;
    });
    targets.push(...layoutSides(doc, top, topPosition, unit));
  });
  doc.descendants((node, nodePosition) => {
    if (isItem && isInside(unit, nodePosition)) {
      return false;
    }
    if (!isListNode(node)) {
      return !node.isTextblock && !node.isAtom;
    }
    const $list = doc.resolve(nodePosition);
    const isBlockList = $list.depth === 0 || isColumnNode($list.parent);
    if (isItem) {
      for (let index = 0; index <= node.childCount; index += 1) {
        const isSamePlace =
          nodePosition === unit.parentPosition &&
          (index === unit.index || index === unit.index + 1);
        if (!isSamePlace) {
          targets.push({ container: nodePosition, index });
        }
      }
    } else if (canSplitLists && isBlockList) {
      for (let index = 1; index < node.childCount; index += 1) {
        targets.push({ container: nodePosition, index });
      }
    }
    return true;
  });
  return targets;
}

/** `item` as an item of `list`: converted (task ⇄ plain) when needed; it takes the list's spacing. */
function itemFor(
  item: ProseMirrorNode,
  list: ProseMirrorNode
): ProseMirrorNode {
  const itemType = itemTypeOf(list);
  if (item.type === itemType && item.attrs.blankLinesBefore === null) {
    return item;
  }
  const attrs: Record<string, unknown> = {
    ...item.attrs,
    blankLinesBefore: null
  };
  if (item.type !== itemType && itemType.name === BLOCK_NODES.taskItem) {
    attrs.checked = false;
  }
  return itemType.create(attrs, item.content, item.marks);
}

/** The number an ordered list shows for its item `index`. */
function itemNumber(list: ProseMirrorNode, index: number): number {
  const start = typeof list.attrs.start === 'number' ? list.attrs.start : 1;
  return list.attrs.numbering === LIST_NUMBERING.repeat ? start : start + index;
}

/**
 * The unit's item in a list of its own, styled like the list it comes from
 * (a numbered item keeps its number); a nested list loses its indentation.
 */
function wrapperFor(unit: BlockUnit, isFromTopLevel: boolean): ProseMirrorNode {
  const list = unit.parent;
  const attrs: Record<string, unknown> = { ...list.attrs };
  if (!isFromTopLevel) {
    attrs.indent = 0;
  }
  if (list.type.name === BLOCK_NODES.orderedList) {
    attrs.start = itemNumber(list, unit.index);
  }
  return list.type.create(attrs, [itemFor(unit.node, list)], list.marks);
}

/** The halves of `list` around gap `index`; the second keeps its numbers. */
function splitList(
  list: ProseMirrorNode,
  index: number
): [ProseMirrorNode, ProseMirrorNode] {
  const items: ProseMirrorNode[] = [];
  list.forEach(item => {
    items.push(item);
  });
  const secondAttrs: Record<string, unknown> = { ...list.attrs };
  if (list.type.name === BLOCK_NODES.orderedList) {
    secondAttrs.start = itemNumber(list, index);
  }
  return [
    list.type.create(list.attrs, items.slice(0, index), list.marks),
    list.type.create(secondAttrs, items.slice(index), list.marks)
  ];
}

/** Whether the written range `written` is block `block` of `segmented` (offsets shifted by `offset`). */
function isWrittenBlock(
  written: { from: number; to: number },
  blocks: ReadonlyArray<{ from: number; to: number }>,
  offset: number
): boolean {
  return blocks.some(
    block =>
      block.from + offset === written.from && block.to + offset === written.to
  );
}

/**
 * Whether the top-level node holding `position` is still its own Markdown
 * block, and, for a column layout, still a layout of as many columns whose
 * blocks are each still a block of their column.
 */
function staysOwnBlock(state: EditorState, position: number): boolean {
  const serialized = currentSerialization(state);
  if (!serialized) {
    return false;
  }
  const index = state.doc.resolve(position).index(0);
  const written = serialized.written.find(block => block.position === index);
  if (!written) {
    return true;
  }
  const { blocks } = segmentMarkdown(serialized.markdown);
  const block = blocks.find(
    candidate => candidate.from === written.from && candidate.to === written.to
  );
  if (!block) {
    return false;
  }
  const top = state.doc.child(index);
  if (!isColumnsNode(top)) {
    return true;
  }
  const columns = block.columns?.columns ?? [];
  return (
    block.kind === BLOCK_KINDS.columns &&
    columns.length === top.childCount &&
    columns.every((column, columnIndex) =>
      (written.children?.[columnIndex] ?? []).every(child =>
        isWrittenBlock(child, column.segmented.blocks, column.bodyFrom)
      )
    )
  );
}

/** The position of the node object `node` in `doc`, if it is there. */
function positionOf(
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
    return !child.isTextblock && !child.isAtom;
  });
  return found;
}

/** A column holding `node`. */
function columnOf(
  doc: ProseMirrorNode,
  node: ProseMirrorNode
): ProseMirrorNode {
  return doc.type.schema.nodes[BLOCK_NODES.column].create(null, node);
}

/**
 * Puts `moved` at `target` in `transaction` (whose document is still the
 * one the target was computed on). Returns `false` when the target does not
 * exist.
 */
function placeAt(
  transaction: Transaction,
  unit: BlockUnit,
  moved: ProseMirrorNode,
  target: DropTarget
): boolean {
  const { doc } = transaction;
  const container =
    target.container === -1 ? doc : doc.nodeAt(target.container);
  if (!container) {
    return false;
  }
  const contentStart = target.container === -1 ? 0 : target.container + 1;
  if (target.side) {
    const neighbour =
      target.index < container.childCount
        ? container.child(target.index)
        : null;
    if (!neighbour) {
      return false;
    }
    if (target.container === -1) {
      // A top-level block and the unit become a 2-column layout.
      const at = childPosition(container, 0, target.index);
      const pair =
        target.side === DROP_SIDES.left
          ? [columnOf(doc, moved), columnOf(doc, neighbour)]
          : [columnOf(doc, neighbour), columnOf(doc, moved)];
      transaction.replaceWith(
        at,
        at + neighbour.nodeSize,
        doc.type.schema.nodes[BLOCK_NODES.columns].create(null, pair)
      );
      return true;
    }
    // One more column, left or right of the block's column.
    const at =
      target.side === DROP_SIDES.left
        ? target.container
        : target.container + container.nodeSize;
    transaction.insert(at, columnOf(doc, moved));
    return true;
  }
  if (isListNode(container)) {
    const at = childPosition(container, contentStart, target.index);
    if (unit.kind === BLOCK_UNIT_KINDS.item) {
      transaction.insert(at, moved);
      return true;
    }
    const [first, second] = splitList(container, target.index);
    transaction.replaceWith(
      target.container,
      target.container + container.nodeSize,
      [first, moved, second]
    );
    return true;
  }
  transaction.insert(
    childPosition(container, contentStart, target.index),
    moved
  );
  return true;
}

/**
 * Moves the unit at `position` into `target` as one undo step: the same
 * node object lands there (a list item is wrapped in a list of its own
 * outside lists, or converted between task and plain items), so the moved
 * block keeps its Markdown as written. A column it leaves empty is removed,
 * and a layout left with one column is unwrapped. The selection goes into
 * it. `null` when the target is not one `dropTargetsFor` offers, or when a
 * block would not stay a block of its own in the Markdown (it would join
 * the block next to it, or end a column, when the note is read again).
 */
export function moveUnitTransaction(
  state: EditorState,
  position: number,
  target: DropTarget
): Transaction | null {
  const { doc } = state;
  const unit = blockUnitAt(doc, position);
  const isOffered = dropTargetsFor(doc, position).some(
    candidate =>
      candidate.container === target.container &&
      candidate.index === target.index &&
      candidate.side === target.side
  );
  if (!unit || !isOffered) {
    return null;
  }
  const destination =
    target.container === -1 ? doc : doc.nodeAt(target.container);
  if (!destination) {
    return null;
  }
  let moved = unit.node;
  if (unit.kind === BLOCK_UNIT_KINDS.item) {
    moved =
      isListNode(destination) && !target.side
        ? itemFor(unit.node, destination)
        : wrapperFor(unit, doc.resolve(unit.parentPosition).depth === 0);
  }
  const transaction = state.tr;
  closeHistory(transaction);
  if (!placeAt(transaction, unit, moved, target)) {
    return null;
  }
  // The unit leaves its place (the target was placed first: its position
  // was computed on the original document).
  const left = blockUnitAt(
    transaction.doc,
    transaction.mapping.map(unit.position, -1)
  );
  if (!left || left.node !== unit.node) {
    return null;
  }
  deletePlaced(transaction, left);
  const landed = positionOf(transaction.doc, moved);
  if (landed === null) {
    return null;
  }
  transaction.setSelection(selectionInside(transaction.doc, landed));
  return staysOwnBlock(state.apply(transaction), landed) ? transaction : null;
}
