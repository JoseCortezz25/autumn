import { Extension, markInputRule } from '@tiptap/core';
import type { KeyboardShortcutCommand } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import {
  FORMATTING_SHORTCUTS,
  FORMATTING_SHORTCUT_IDS
} from '../../editor/formatting-shortcuts';
import type { FormattingShortcutId } from '../../editor/formatting-shortcuts';
import { BLOCK_MARKS, BLOCK_NODES } from './block-schema';

/** `++text++` typed with its closing `++` (no HTML `<u>`). */
const UNDERLINE_INPUT_PATTERN = /(?:^|[^+])(\+\+(?!\s)([^+]+?)(?<!\s)\+\+)$/;

/**
 * Positions of the task items whose first line the selection touches (the
 * innermost item of each line, like the Raw/Live editor's `⌘Enter`).
 */
function touchedTaskItems(state: EditorState): number[] {
  const { from, to } = state.selection;
  const positions = new Set<number>();
  state.doc.nodesBetween(from, to, (node, position) => {
    if (!node.isTextblock) {
      return true;
    }
    const resolved = state.doc.resolve(position);
    if (
      resolved.parent.type.name === BLOCK_NODES.taskItem &&
      resolved.index() === 0
    ) {
      positions.add(resolved.before());
    }
    return false;
  });
  return [...positions];
}

/** Flips the checkbox of every task the selection touches. */
export function toggleTouchedTasks(
  state: EditorState,
  dispatch?: (transaction: Transaction) => void
): boolean {
  const positions = touchedTaskItems(state);
  if (positions.length === 0) {
    return false;
  }
  if (dispatch) {
    const transaction = state.tr;
    for (const position of positions) {
      const item = transaction.doc.nodeAt(position);
      if (item) {
        transaction.setNodeMarkup(position, undefined, {
          ...item.attrs,
          checked: !item.attrs.checked
        });
      }
    }
    dispatch(transaction);
  }
  return true;
}

/**
 * The formatting shortcuts of the Raw/Live editor (`FORMATTING_SHORTCUTS`,
 * also listed in Settings → Shortcuts) bound to the block editor's marks and
 * nodes. Runs before the defaults of the individual extensions.
 */
export const BlockEditorKeymap = Extension.create({
  name: 'blockEditorKeymap',

  priority: 1000,

  addKeyboardShortcuts() {
    const { editor } = this;
    const ids = FORMATTING_SHORTCUT_IDS;
    const commands: Partial<
      Record<FormattingShortcutId, KeyboardShortcutCommand>
    > = {
      [ids.bold]: () => editor.commands.toggleBold(),
      [ids.italic]: () => editor.commands.toggleItalic(),
      [ids.strike]: () => editor.commands.toggleStrike(),
      [ids.underline]: () => editor.commands.toggleUnderline(),
      [ids.code]: () => editor.commands.toggleInlineCode(),
      [ids.highlight]: () => editor.commands.toggleHighlight(),
      [ids.heading1]: () => editor.commands.toggleHeading({ level: 1 }),
      [ids.heading2]: () => editor.commands.toggleHeading({ level: 2 }),
      [ids.heading3]: () => editor.commands.toggleHeading({ level: 3 }),
      [ids.bulletList]: () => editor.commands.toggleBulletList(),
      [ids.orderedList]: () => editor.commands.toggleOrderedList(),
      [ids.taskList]: () => editor.commands.toggleTaskList(),
      [ids.quote]: () => editor.commands.toggleBlockquote(),
      // Off a task, `⌘Enter` falls through to the line break default.
      [ids.toggleTask]: () =>
        toggleTouchedTasks(editor.state, transaction =>
          editor.view.dispatch(transaction)
        )
    };
    const bindings: Record<string, KeyboardShortcutCommand> = {};
    for (const shortcut of FORMATTING_SHORTCUTS) {
      const command = commands[shortcut.id];
      if (command) {
        bindings[shortcut.key] = command;
      }
    }
    return bindings;
  },

  addInputRules() {
    const underline = this.editor.schema.marks[BLOCK_MARKS.underline];
    return underline
      ? [markInputRule({ find: UNDERLINE_INPUT_PATTERN, type: underline })]
      : [];
  }
});
