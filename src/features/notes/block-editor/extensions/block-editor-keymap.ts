import { Extension, markInputRule } from '@tiptap/core';
import type { KeyboardShortcutCommand } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { indentLess, indentMore } from '@codemirror/commands';
import {
  FORMATTING_SHORTCUTS,
  FORMATTING_SHORTCUT_IDS
} from '../../editor/formatting-shortcuts';
import type { FormattingShortcutId } from '../../editor/formatting-shortcuts';
import { INLINE_FORMATS, LIST_KINDS } from '../../editor/formatting-transforms';
import {
  toggleBlockquoteFormat,
  toggleHeadingFormat,
  toggleHighlightFormat,
  toggleInlineFormat,
  toggleListFormat,
  toggleSourceTasks
} from '../block-formatting';
import {
  LINE_DIRECTIONS,
  LINE_KEYS,
  copyLine,
  deleteLine,
  moveLine
} from '../block-lines';
import { runSourceTransform, sourceCommands } from '../source-text-bridge';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_MARKS, BLOCK_NODES } from './block-schema';
import { startLinkEdit } from './link-field';
import { focusSelectionToolbar } from './selection-toolbar';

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
 * Tiptap's own formatting chords the Raw/Live editor never had (code
 * block, quote, strike, paragraph, headings 4–6): swallowed, so the block
 * editor binds exactly the shortcuts Settings → Shortcuts lists.
 */
const UNLISTED_CHORDS = [
  'Mod-Alt-c',
  'Mod-Shift-b',
  'Mod-Shift-s',
  'Mod-Alt-0',
  'Mod-Alt-4',
  'Mod-Alt-5',
  'Mod-Alt-6'
];

/**
 * The formatting shortcuts of the Raw/Live editor (`FORMATTING_SHORTCUTS`,
 * also listed in Settings → Shortcuts) bound to the block editor's
 * formatting commands (`block-formatting.ts`, Live's semantics). Every
 * formatting chord is handled, so WebKit never runs its own rich-text
 * command; `⌘Enter` off a task falls through to the line break default.
 */
export const BlockEditorKeymap = Extension.create<{
  runtime: BlockEditorRuntime;
}>({
  name: 'blockEditorKeymap',

  priority: 1000,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    const { runtime } = this.options;
    const ids = FORMATTING_SHORTCUT_IDS;
    const handled =
      (run: () => unknown): KeyboardShortcutCommand =>
      () => {
        run();
        return true;
      };
    const commands: Partial<
      Record<FormattingShortcutId, KeyboardShortcutCommand>
    > = {
      [ids.bold]: handled(() =>
        toggleInlineFormat(editor, INLINE_FORMATS.bold)
      ),
      [ids.italic]: handled(() =>
        toggleInlineFormat(editor, INLINE_FORMATS.italic)
      ),
      [ids.strike]: handled(() =>
        toggleInlineFormat(editor, INLINE_FORMATS.strike)
      ),
      [ids.underline]: handled(() =>
        toggleInlineFormat(editor, INLINE_FORMATS.underline)
      ),
      [ids.code]: handled(() =>
        toggleInlineFormat(editor, INLINE_FORMATS.code)
      ),
      [ids.highlight]: handled(() => toggleHighlightFormat(editor)),
      [ids.link]: handled(() =>
        startLinkEdit(editor, runtime.formattingLabels.linkUrlPlaceholder)
      ),
      [ids.heading1]: handled(() => toggleHeadingFormat(editor, 1)),
      [ids.heading2]: handled(() => toggleHeadingFormat(editor, 2)),
      [ids.heading3]: handled(() => toggleHeadingFormat(editor, 3)),
      [ids.bulletList]: handled(() =>
        toggleListFormat(editor, LIST_KINDS.bullet)
      ),
      [ids.orderedList]: handled(() =>
        toggleListFormat(editor, LIST_KINDS.ordered)
      ),
      [ids.taskList]: handled(() => toggleListFormat(editor, LIST_KINDS.task)),
      [ids.quote]: handled(() => toggleBlockquoteFormat(editor)),
      [ids.toggleTask]: () =>
        toggleTouchedTasks(editor.state, transaction =>
          editor.view.dispatch(transaction)
        ) || toggleSourceTasks(editor),
      [ids.focusToolbar]: () => focusSelectionToolbar(editor.view)
    };
    // The Live editor's line commands (CodeMirror defaults).
    const bindings: Record<string, KeyboardShortcutCommand> = {
      [LINE_KEYS.moveUp]: () => moveLine(editor, LINE_DIRECTIONS.up),
      [LINE_KEYS.moveDown]: () => moveLine(editor, LINE_DIRECTIONS.down),
      [LINE_KEYS.copyUp]: () => copyLine(editor, LINE_DIRECTIONS.up),
      [LINE_KEYS.copyDown]: () => copyLine(editor, LINE_DIRECTIONS.down),
      [LINE_KEYS.delete]: () => deleteLine(editor)
    };
    for (const chord of UNLISTED_CHORDS) {
      bindings[chord] = () => true;
    }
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

/**
 * Tab and Shift+Tab never move focus out of the note (as in Live): after
 * the list keys (nest / un-nest an item) and the code keys, they indent or
 * outdent source text and are swallowed elsewhere. `⌘]` / `⌘[` do the same
 * as Tab / Shift+Tab (CodeMirror's indent / outdent line).
 */
export const TabFocusGuard = Extension.create({
  name: 'tabFocusGuard',

  priority: 1,

  addKeyboardShortcuts() {
    const { editor } = this;
    const indent = (direction: 1 | -1) => () => {
      if (direction > 0) {
        if (
          editor.commands.sinkListItem(BLOCK_NODES.listItem) ||
          editor.commands.sinkListItem(BLOCK_NODES.taskItem)
        ) {
          return true;
        }
      } else if (
        editor.commands.liftListItem(BLOCK_NODES.listItem) ||
        editor.commands.liftListItem(BLOCK_NODES.taskItem)
      ) {
        return true;
      }
      runSourceTransform(
        editor.state,
        transaction => editor.view.dispatch(transaction),
        sourceCommands(direction > 0 ? indentMore : indentLess)
      );
      return true;
    };
    return {
      Tab: () => true,
      'Shift-Tab': () => true,
      'Mod-]': indent(1),
      'Mod-[': indent(-1)
    };
  }
});
