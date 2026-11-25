import type { Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { LIST_KINDS } from '../editor/formatting-transforms';
import type { ListKind } from '../editor/formatting-transforms';
import { markdownToNodes, withoutLayouts } from './block-editor-commands';
import {
  liftOutOfListsFormat,
  toggleBlockquoteFormat,
  toggleHeadingFormat,
  toggleListFormat
} from './block-formatting';
import { BLOCK_UNIT_KINDS, blockUnitAt, selectionInside } from './block-units';
import type { BlockUnit } from './block-units';
import { BLOCK_NODES } from './extensions/block-schema';
import { renderBlockMarkdown } from './markdown/block-markdown-renderer';

/**
 * "Turn into" of the block menu: what a block can become and the change
 * itself, with the formatting commands' semantics where they exist (a
 * heading or a list made from the menu is the one `⌘⌥1` or `⌘⇧8` makes).
 */

export const TURN_INTO_KINDS = {
  text: 'text',
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  quote: 'quote',
  codeBlock: 'codeBlock',
  callout: 'callout'
} as const;

export type TurnIntoKind =
  (typeof TURN_INTO_KINDS)[keyof typeof TURN_INTO_KINDS];

export interface TurnIntoChoice {
  kind: TurnIntoKind;
  /** What the block is now (shown checked; choosing it changes nothing). */
  isCurrent: boolean;
}

const kinds = TURN_INTO_KINDS;

/** Every kind a paragraph or a heading can become. */
const TEXT_CHOICES: ReadonlyArray<TurnIntoKind> = Object.values(kinds);

/** A list item: text, a heading, or another kind of list (the whole list, P-FMT-11). */
const ITEM_CHOICES: ReadonlyArray<TurnIntoKind> = [
  kinds.text,
  kinds.heading1,
  kinds.heading2,
  kinds.heading3,
  kinds.bulletList,
  kinds.orderedList,
  kinds.taskList
];

/** A quote or a callout: its blocks unwrapped, or the other container. */
const CONTAINER_CHOICES: ReadonlyArray<TurnIntoKind> = [
  kinds.text,
  kinds.quote,
  kinds.callout
];

const CODE_CHOICES: ReadonlyArray<TurnIntoKind> = [kinds.text, kinds.codeBlock];

const LIST_KIND_OF: Record<string, ListKind> = {
  [BLOCK_NODES.bulletList]: LIST_KINDS.bullet,
  [BLOCK_NODES.orderedList]: LIST_KINDS.ordered,
  [BLOCK_NODES.taskList]: LIST_KINDS.task
};

const LIST_KIND_CHOICE: Record<ListKind, TurnIntoKind> = {
  [LIST_KINDS.bullet]: kinds.bulletList,
  [LIST_KINDS.ordered]: kinds.orderedList,
  [LIST_KINDS.task]: kinds.taskList
};

const HEADING_CHOICES: Record<number, TurnIntoKind> = {
  1: kinds.heading1,
  2: kinds.heading2,
  3: kinds.heading3
};

/** A paragraph of images only (an image line or row): nothing to turn into. */
function isImageLine(node: ProseMirrorNode): boolean {
  let hasImage = false;
  let hasText = false;
  node.forEach(child => {
    if (child.type.name === BLOCK_NODES.image) {
      hasImage = true;
    } else if (!child.isText || (child.text ?? '').trim() !== '') {
      hasText = true;
    }
  });
  return hasImage && !hasText;
}

interface UnitKinds {
  current: TurnIntoKind | null;
  choices: ReadonlyArray<TurnIntoKind>;
}

function unitKinds(unit: BlockUnit): UnitKinds {
  const { node } = unit;
  if (unit.kind === BLOCK_UNIT_KINDS.item) {
    const listKind = LIST_KIND_OF[unit.parent.type.name];
    return {
      current: listKind ? LIST_KIND_CHOICE[listKind] : null,
      choices: ITEM_CHOICES
    };
  }
  switch (node.type.name) {
    case BLOCK_NODES.paragraph:
      return isImageLine(node)
        ? { current: null, choices: [] }
        : { current: kinds.text, choices: TEXT_CHOICES };
    case BLOCK_NODES.heading:
      return {
        current: HEADING_CHOICES[Number(node.attrs.level)] ?? null,
        choices: TEXT_CHOICES
      };
    case BLOCK_NODES.blockquote:
      return { current: kinds.quote, choices: CONTAINER_CHOICES };
    case BLOCK_NODES.callout:
      return { current: kinds.callout, choices: CONTAINER_CHOICES };
    case BLOCK_NODES.codeBlock:
      return { current: kinds.codeBlock, choices: CODE_CHOICES };
    default:
      return { current: null, choices: [] };
  }
}

/** What the unit at `position` can be turned into (empty: nothing). */
export function turnIntoChoices(
  doc: ProseMirrorNode,
  position: number
): TurnIntoChoice[] {
  const unit = blockUnitAt(doc, position);
  if (!unit) {
    return [];
  }
  const { current, choices } = unitKinds(unit);
  return choices.map(kind => ({ kind, isCurrent: kind === current }));
}

/** End of the unit's first text block (its first line, for an item). */
function firstTextEnd(unit: BlockUnit): number | null {
  if (unit.node.isTextblock) {
    return unit.position + unit.node.nodeSize - 1;
  }
  let end: number | null = null;
  unit.node.descendants((child, offset) => {
    if (end === null && child.isTextblock) {
      end = unit.position + 1 + offset + child.nodeSize - 1;
    }
    return end === null;
  });
  return end;
}

/** The inline Markdown of a text block (what a code block shows of it). */
function inlineMarkdown(node: ProseMirrorNode): string {
  const paragraph = node.type.schema.nodes[BLOCK_NODES.paragraph];
  return renderBlockMarkdown(
    paragraph.create({ markOrder: node.attrs.markOrder ?? null }, node.content)
  );
}

/** Replaces the unit with `nodes` as one undo step; the caret goes into the first. */
function replaceUnit(
  editor: Editor,
  unit: BlockUnit,
  nodes: ReadonlyArray<ProseMirrorNode>
): boolean {
  const transaction = editor.state.tr;
  closeHistory(transaction);
  transaction.replaceWith(
    unit.position,
    unit.position + unit.node.nodeSize,
    Fragment.fromArray([...nodes])
  );
  transaction.setSelection(selectionInside(transaction.doc, unit.position));
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}

function contentNodes(node: ProseMirrorNode): ProseMirrorNode[] {
  const nodes: ProseMirrorNode[] = [];
  node.forEach(child => {
    nodes.push(child);
  });
  return nodes;
}

/** A quote or callout: unwrapped, or rewrapped in the other container (same blocks). */
function turnContainerInto(
  editor: Editor,
  unit: BlockUnit,
  kind: TurnIntoKind
): boolean {
  const { nodes } = editor.schema;
  const body = contentNodes(unit.node);
  const tight = unit.node.attrs.tight === true;
  switch (kind) {
    case kinds.text:
      return replaceUnit(editor, unit, body);
    case kinds.quote:
      return replaceUnit(editor, unit, [
        nodes[BLOCK_NODES.blockquote].create({ tight }, body)
      ]);
    case kinds.callout:
      return replaceUnit(editor, unit, [
        nodes[BLOCK_NODES.callout].create({ tight }, body)
      ]);
    default:
      return false;
  }
}

/** A paragraph, heading or list item, with the formatting commands at its first line. */
function turnTextInto(
  editor: Editor,
  unit: BlockUnit,
  kind: TurnIntoKind,
  current: TurnIntoKind | null
): boolean {
  const caret = firstTextEnd(unit);
  if (caret === null) {
    return false;
  }
  const { nodes } = editor.schema;
  if (kind === kinds.codeBlock) {
    const text = inlineMarkdown(unit.node);
    return replaceUnit(editor, unit, [
      nodes[BLOCK_NODES.codeBlock].create(
        null,
        text === '' ? null : editor.schema.text(text)
      )
    ]);
  }
  if (kind === kinds.callout) {
    return replaceUnit(editor, unit, [
      nodes[BLOCK_NODES.callout].create(null, unit.node)
    ]);
  }
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, caret))
  );
  const level = Number(unit.node.attrs.level);
  switch (kind) {
    case kinds.text:
      if (unit.kind === BLOCK_UNIT_KINDS.item) {
        return liftOutOfListsFormat(editor);
      }
      return unit.node.type.name === BLOCK_NODES.heading
        ? toggleHeadingFormat(editor, level)
        : false;
    case kinds.heading1:
      return toggleHeadingFormat(editor, 1);
    case kinds.heading2:
      return toggleHeadingFormat(editor, 2);
    case kinds.heading3:
      return toggleHeadingFormat(editor, 3);
    case kinds.bulletList:
      return toggleListFormat(editor, LIST_KINDS.bullet);
    case kinds.orderedList:
      return toggleListFormat(editor, LIST_KINDS.ordered);
    case kinds.taskList:
      return toggleListFormat(editor, LIST_KINDS.task);
    case kinds.quote:
      return current === kinds.quote ? false : toggleBlockquoteFormat(editor);
    default:
      return false;
  }
}

/**
 * Turns the unit at `position` into `kind` (one undo step); choosing what
 * it already is changes nothing. A paragraph or heading becomes a code
 * block holding its inline Markdown (`**x**` stays `**x**`, so nothing is
 * lost) and a code block becomes the blocks its text reads as. Returns
 * whether the note changed.
 */
export function turnUnitInto(
  editor: Editor,
  position: number,
  kind: TurnIntoKind
): boolean {
  const unit = blockUnitAt(editor.state.doc, position);
  if (!unit) {
    return false;
  }
  const { current, choices } = unitKinds(unit);
  if (kind === current || !choices.includes(kind)) {
    return false;
  }
  switch (unit.node.type.name) {
    case BLOCK_NODES.blockquote:
    case BLOCK_NODES.callout:
      return turnContainerInto(editor, unit, kind);
    case BLOCK_NODES.codeBlock: {
      const text = unit.node.textContent;
      const read =
        text.trim() === ''
          ? [editor.schema.nodes[BLOCK_NODES.paragraph].create()]
          : markdownToNodes(text, editor.schema);
      // In a column, a layout read from the code gives its blocks.
      const nodes = unit.parentPosition === -1 ? read : withoutLayouts(read);
      return replaceUnit(editor, unit, nodes);
    }
    default:
      return turnTextInto(editor, unit, kind, current);
  }
}
