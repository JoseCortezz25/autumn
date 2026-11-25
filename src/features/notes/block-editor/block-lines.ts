import type { Editor } from '@tiptap/core';
import {
  copyLineDown,
  copyLineUp,
  moveLineDown,
  moveLineUp
} from '@codemirror/commands';
import { EditorSelection } from '@codemirror/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { BLOCK_NODES } from './extensions/block-schema';
import { runSourceTransform, sourceCommands } from './source-text-bridge';
import type { SourceTransform } from './source-text-bridge';

/**
 * The Live editor's line commands (CodeMirror defaults) in the block
 * editor: `⌥↑` / `⌥↓` move the line, `⇧⌥↑` / `⇧⌥↓` duplicate it, `⌘⇧K`
 * deletes it. A "line" is the block under the caret: its list item, or
 * the block itself at the top level, in a quote or in a callout. Inside
 * code and Markdown kept as source, the source lines move (Live's own
 * commands), and the block moves once the line is at its edge.
 */

export const LINE_DIRECTIONS = { up: -1, down: 1 } as const;

export type LineDirection =
  (typeof LINE_DIRECTIONS)[keyof typeof LINE_DIRECTIONS];

const LIST_ITEMS: ReadonlySet<string> = new Set([
  BLOCK_NODES.listItem,
  BLOCK_NODES.taskItem
]);

interface LineUnit {
  node: ProseMirrorNode;
  /** Position before the unit. */
  position: number;
  parent: ProseMirrorNode;
  index: number;
}

/** The block a line command acts on. */
function lineUnitOf(editor: Editor): LineUnit | null {
  const { selection, doc } = editor.state;
  if (selection instanceof NodeSelection && selection.$from.depth === 0) {
    return {
      node: selection.node,
      position: selection.from,
      parent: doc,
      index: selection.$from.index(0)
    };
  }
  const { $from } = selection;
  if ($from.depth === 0) {
    return null;
  }
  let depth = 1;
  for (let at = $from.depth; at > 0; at -= 1) {
    if (LIST_ITEMS.has($from.node(at).type.name)) {
      depth = at;
      break;
    }
  }
  if (depth === 1) {
    // In a quote or a callout, its own block moves inside it.
    for (let at = $from.depth - 1; at > 0; at -= 1) {
      const name = $from.node(at).type.name;
      if (name === BLOCK_NODES.blockquote || name === BLOCK_NODES.callout) {
        depth = at + 1;
        break;
      }
    }
  }
  return {
    node: $from.node(depth),
    position: $from.before(depth),
    parent: $from.node(depth - 1),
    index: $from.index(depth - 1)
  };
}

/** The selection moved by `delta` positions (same kind of selection). */
function shiftedSelection(
  transaction: Transaction,
  selection: Selection,
  delta: number
): Selection {
  if (selection instanceof NodeSelection) {
    return NodeSelection.create(transaction.doc, selection.from + delta);
  }
  return TextSelection.create(
    transaction.doc,
    selection.anchor + delta,
    selection.head + delta
  );
}

function runSource(editor: Editor, transform: SourceTransform): boolean {
  return runSourceTransform(
    editor.state,
    transaction => editor.view.dispatch(transaction),
    transform
  );
}

/** `⌥↑` / `⌥↓`: swaps the line with the one above or below. */
export function moveLine(editor: Editor, direction: LineDirection): boolean {
  if (
    runSource(editor, sourceCommands(direction < 0 ? moveLineUp : moveLineDown))
  ) {
    return true;
  }
  const unit = lineUnitOf(editor);
  if (!unit) {
    return false;
  }
  const target = unit.index + direction;
  if (target < 0 || target >= unit.parent.childCount) {
    return true;
  }
  const sibling = unit.parent.child(target);
  const { state } = editor;
  const transaction = state.tr;
  // The same node objects, swapped: both keep their Markdown as written.
  if (direction < 0) {
    const start = unit.position - sibling.nodeSize;
    transaction.replaceWith(start, unit.position + unit.node.nodeSize, [
      unit.node,
      sibling
    ]);
  } else {
    const end = unit.position + unit.node.nodeSize + sibling.nodeSize;
    transaction.replaceWith(unit.position, end, [sibling, unit.node]);
  }
  const delta = direction < 0 ? -sibling.nodeSize : sibling.nodeSize;
  transaction.setSelection(
    shiftedSelection(transaction, state.selection, delta)
  );
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}

/** `⇧⌥↑` / `⇧⌥↓`: duplicates the line; the caret goes to the copy in that direction. */
export function copyLine(editor: Editor, direction: LineDirection): boolean {
  if (
    runSource(editor, sourceCommands(direction < 0 ? copyLineUp : copyLineDown))
  ) {
    return true;
  }
  const unit = lineUnitOf(editor);
  if (!unit) {
    return false;
  }
  const { state } = editor;
  const copy = unit.node.type.create(
    unit.node.attrs,
    unit.node.content,
    unit.node.marks
  );
  const transaction = state.tr.insert(unit.position + unit.node.nodeSize, copy);
  const delta = direction > 0 ? unit.node.nodeSize : 0;
  transaction.setSelection(
    shiftedSelection(transaction, state.selection, delta)
  );
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}

/** Deletes the source lines the selection touches (CodeMirror's `deleteLine`). */
const deleteSourceLines: SourceTransform = state => {
  const { main } = state.selection;
  const first = state.doc.lineAt(main.from);
  const last = state.doc.lineAt(main.to);
  // Never the code fences: only lines strictly inside the text.
  if (first.number === 1 || last.number === state.doc.lines) {
    return null;
  }
  const from = first.from;
  const to = last.to + 1;
  const changes = state.changes({ from, to });
  return {
    changes,
    selection: EditorSelection.single(Math.min(from, changes.newLength))
  };
};

/** Deletes the source lines a code / source block holds (no fences there). */
const deleteBlockSourceLines: SourceTransform = state => {
  const { main } = state.selection;
  const first = state.doc.lineAt(main.from);
  const last = state.doc.lineAt(main.to);
  const from = first.number > 1 ? first.from - 1 : first.from;
  const to =
    first.number > 1 || last.number === state.doc.lines ? last.to : last.to + 1;
  const changes = state.changes({ from, to });
  return {
    changes,
    selection: EditorSelection.single(
      Math.min(changes.mapPos(main.from, -1), changes.newLength)
    )
  };
};

/** `⌘⇧K`: deletes the line (the block under the caret). */
export function deleteLine(editor: Editor): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const block = $from.parent;
  const isCode = block.type.name === BLOCK_NODES.codeBlock;
  const isSourceWithLines =
    block.type.spec.code === true && block.textContent.includes('\n');
  if (
    (isCode && runSource(editor, deleteSourceLines)) ||
    (isSourceWithLines && !isCode && runSource(editor, deleteBlockSourceLines))
  ) {
    return true;
  }
  const unit = lineUnitOf(editor);
  if (!unit) {
    return false;
  }
  const transaction = state.tr;
  const isOnlyBlock = unit.parent === state.doc && state.doc.childCount === 1;
  if (isOnlyBlock) {
    const paragraph = state.schema.nodes[BLOCK_NODES.paragraph];
    transaction.replaceWith(
      unit.position,
      unit.position + unit.node.nodeSize,
      paragraph.create()
    );
  } else if (
    unit.parent.childCount === 1 &&
    LIST_ITEMS.has(unit.node.type.name)
  ) {
    // The last item of a list: the whole list goes.
    const $unit = state.doc.resolve(unit.position);
    transaction.delete($unit.before(), $unit.after());
  } else {
    transaction.delete(unit.position, unit.position + unit.node.nodeSize);
  }
  const at = Math.min(
    transaction.mapping.map(unit.position),
    transaction.doc.content.size
  );
  transaction.setSelection(Selection.near(transaction.doc.resolve(at), 1));
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}
