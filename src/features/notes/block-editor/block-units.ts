import type { Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { BLOCK_NODES, LIST_NUMBERING } from './extensions/block-schema';
import { currentSerialization } from './extensions/markdown-sync';
import { isSpacerNode } from './markdown/block-document';
import { segmentMarkdown } from './markdown/markdown-segmenter';

/**
 * Blocks as the block handle, its menu and drag and drop see them
 * ("units"): every top-level block, and every list item at any depth (its
 * nested items go with it). Moves reuse the node objects themselves, so a
 * moved block keeps its Markdown as written (`markdown/block-source-map.ts`
 * knows untouched blocks by identity): only the separators around it change.
 */

export const BLOCK_UNIT_KINDS = {
  /** A top-level block. */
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

/**
 * The unit holding the selection: its innermost list item, otherwise its
 * top-level block (a selected top-level block is its own unit).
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

/**
 * Deletes `placed`: the only block of the note becomes an empty line, the
 * last item of a list takes the list with it.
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
  if (
    placed.parent.childCount === 1 &&
    LIST_ITEM_NAMES.has(placed.node.type.name)
  ) {
    const $placed = doc.resolve(placed.position);
    transaction.delete($placed.before(), $placed.after());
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

/** Where a dragged unit can go: a gap between the children of a container. */
export interface DropTarget {
  /** Position before the receiving list; `-1` for the document (top level). */
  container: number;
  /** The gap: before child `index` of the container (`childCount`: at the end). */
  index: number;
}

/**
 * Lists that Markdown would read as one list when only a blank line
 * separates them (same bullet character, or same ordered delimiter; a task
 * list is a bullet list too).
 */
function listFamily(list: ProseMirrorNode): string {
  if (list.type.name === BLOCK_NODES.orderedList) {
    const delimiter: unknown = list.attrs.delimiter;
    return `ordered${typeof delimiter === 'string' ? delimiter : '.'}`;
  }
  const marker: unknown = list.attrs.marker;
  return `bullet${typeof marker === 'string' ? marker : '-'}`;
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
 * Every gap the unit at `position` can be dropped in, in document order:
 * - a top-level block goes between top-level blocks, or between two items
 *   of a top-level list (the list is split around it; an empty line or a
 *   list never splits a list);
 * - a list item goes into any list (at any depth, not inside itself), or
 *   to the top level as a list of its own, except right next to a list
 *   Markdown would join it with (that list's own gaps are offered).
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
  const targets: DropTarget[] = [];
  const isItem = unit.kind === BLOCK_UNIT_KINDS.item;
  const family = isItem ? listFamily(unit.parent) : null;
  for (let index = 0; index <= doc.childCount; index += 1) {
    if (!isItem) {
      if (index !== unit.index && index !== unit.index + 1) {
        targets.push({ container: -1, index });
      }
      continue;
    }
    const before = index > 0 ? doc.child(index - 1) : null;
    const after = index < doc.childCount ? doc.child(index) : null;
    const joins = (node: ProseMirrorNode | null) =>
      node !== null && isListNode(node) && listFamily(node) === family;
    if (!joins(before) && !joins(after)) {
      targets.push({ container: -1, index });
    }
  }
  const canSplitLists =
    !isItem && !isSpacerNode(unit.node) && !isListNode(unit.node);
  doc.descendants((node, nodePosition) => {
    if (isItem && isInside(unit, nodePosition)) {
      return false;
    }
    if (!isListNode(node)) {
      return !node.isTextblock && !node.isAtom;
    }
    const isTopLevel = doc.resolve(nodePosition).depth === 0;
    if (isItem) {
      for (let index = 0; index <= node.childCount; index += 1) {
        const isSamePlace =
          nodePosition === unit.parentPosition &&
          (index === unit.index || index === unit.index + 1);
        if (!isSamePlace) {
          targets.push({ container: nodePosition, index });
        }
      }
    } else if (canSplitLists && isTopLevel) {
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

/** Whether the top-level node holding `position` is still its own Markdown block. */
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
  return segmentMarkdown(serialized.markdown).blocks.some(
    block => block.from === written.from && block.to === written.to
  );
}

/**
 * Moves the unit at `position` into the gap `target` as one undo step: the
 * same node object lands there (a list item is wrapped in a list of its own
 * at the top level, or converted between task and plain items), so the
 * moved block keeps its Markdown as written. The selection goes into it.
 * `null` when the gap is not one `dropTargetsFor` offers, or when the
 * moved block would not stay a block of its own in the Markdown (it would
 * join the block next to it when the note is read again).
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
      candidate.index === target.index
  );
  if (!unit || !isOffered) {
    return null;
  }
  const transaction = state.tr;
  closeHistory(transaction);
  const unitEnd = unit.position + unit.node.nodeSize;
  let landed: number;
  if (target.container === -1) {
    const insertAt = childPosition(doc, 0, target.index);
    if (unit.kind === BLOCK_UNIT_KINDS.block) {
      transaction.delete(unit.position, unitEnd);
      landed = transaction.mapping.map(insertAt);
      transaction.insert(landed, unit.node);
    } else {
      const isFromTopLevel = doc.resolve(unit.parentPosition).depth === 0;
      const wrapper = wrapperFor(unit, isFromTopLevel);
      deletePlaced(transaction, unit);
      const at = transaction.mapping.map(insertAt);
      transaction.insert(at, wrapper);
      landed = at + 1;
    }
  } else {
    const list = doc.nodeAt(target.container);
    if (!list) {
      return null;
    }
    if (unit.kind === BLOCK_UNIT_KINDS.item) {
      const insertAt = childPosition(list, target.container + 1, target.index);
      const item = itemFor(unit.node, list);
      deletePlaced(transaction, unit);
      landed = transaction.mapping.map(insertAt);
      transaction.insert(landed, item);
    } else {
      transaction.delete(unit.position, unitEnd);
      const listAt = transaction.mapping.map(target.container);
      const [first, second] = splitList(list, target.index);
      transaction.replaceWith(listAt, listAt + list.nodeSize, [
        first,
        unit.node,
        second
      ]);
      landed = listAt + first.nodeSize;
    }
  }
  transaction.setSelection(selectionInside(transaction.doc, landed));
  return staysOwnBlock(state.apply(transaction), landed) ? transaction : null;
}
