import {
  completionStatus,
  pickedCompletion,
  startCompletion
} from '@codemirror/autocomplete';
import type {
  Completion,
  CompletionContext,
  CompletionResult
} from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import type { Command, EditorView } from '@codemirror/view';
import {
  INLINE_FORMATS,
  LIST_KINDS,
  activeHighlightColor,
  exitEmptyListItem,
  indentListItems,
  insertHorizontalRule,
  insertLink,
  insertTable,
  insertWikilink,
  removeHighlight,
  removeTextColor,
  toggleBlockquote,
  toggleCodeBlock,
  toggleHeading,
  toggleHighlight,
  toggleTextColor,
  toggleInlineFormat,
  toggleList
} from './formatting-transforms';
import type { FormattingEdit } from './formatting-transforms';
import {
  FORMATTING_SHORTCUTS,
  formatShortcutKey
} from './formatting-shortcuts';
import type { FormattingShortcutId } from './formatting-shortcuts';
import type { HighlightColor } from './highlight-syntax';
import {
  getLastHighlightColor,
  setLastHighlightColor
} from './last-highlight-color';
import { setLastTextColor } from './last-text-color';
import { taskToggleChange } from './live-preview-plan';
import type { TextChange } from './live-preview-plan';
import {
  SLASH_COMMANDS,
  SLASH_COMMAND_IDS,
  applySlashCommand,
  slashQueryAt
} from './slash-commands';
import type { SlashCommandId } from './slash-commands';

/** Thin CodeMirror commands over the pure `formatting-transforms`. */

export const FORMATTING_ACTIONS = {
  bold: 'bold',
  italic: 'italic',
  strike: 'strike',
  underline: 'underline',
  code: 'code',
  highlight: 'highlight',
  link: 'link',
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  quote: 'quote',
  codeBlock: 'codeBlock',
  divider: 'divider',
  table: 'table',
  wikilink: 'wikilink',
  image: 'image',
  toggleTask: 'toggleTask'
} as const;

export type FormattingAction =
  (typeof FORMATTING_ACTIONS)[keyof typeof FORMATTING_ACTIONS];

/** Copy for inserted Markdown and the `/` menu (read at call time). */
export interface FormattingLabels {
  tableHeader: (column: number) => string;
  calloutPlaceholder: string;
  linkUrlPlaceholder: string;
  slashCommands: Record<SlashCommandId, string>;
}

export interface FormattingRuntime {
  readonly formattingLabels: FormattingLabels;
  /** Opens the image file picker; files come back through the image flow. */
  onRequestImage: () => void;
  /** Creates a database for this note and inserts its block at the caret. */
  onRequestDatabase: () => void;
  /** Creates a meeting hosted by this note and inserts its marker at the caret. */
  onRequestMeeting: () => void;
}

function dispatchEdit(view: EditorView, edit: FormattingEdit | null): boolean {
  if (!edit) {
    return false;
  }
  if (!edit.changes.empty || !edit.selection.eq(view.state.selection)) {
    view.dispatch({
      changes: edit.changes,
      selection: edit.selection,
      scrollIntoView: true,
      userEvent: 'input.format'
    });
  }
  return true;
}

/** Toggles the task checkbox on every line touched by the selection. */
function toggleTasksInSelection(view: EditorView): boolean {
  const { state } = view;
  const changes: TextChange[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to).number;
    for (let number = first; number <= last; number += 1) {
      if (seen.has(number)) {
        continue;
      }
      seen.add(number);
      const line = state.doc.line(number);
      const change = taskToggleChange(line.text, line.from);
      if (change) {
        changes.push(change);
      }
    }
  }
  if (changes.length === 0) {
    return false;
  }
  view.dispatch({ changes, userEvent: 'input.toggle-task' });
  return true;
}

export function formattingCommand(
  action: FormattingAction,
  runtime: FormattingRuntime
): Command {
  return view => {
    const { state } = view;
    switch (action) {
      case FORMATTING_ACTIONS.bold:
        return dispatchEdit(
          view,
          toggleInlineFormat(state, INLINE_FORMATS.bold)
        );
      case FORMATTING_ACTIONS.italic:
        return dispatchEdit(
          view,
          toggleInlineFormat(state, INLINE_FORMATS.italic)
        );
      case FORMATTING_ACTIONS.strike:
        return dispatchEdit(
          view,
          toggleInlineFormat(state, INLINE_FORMATS.strike)
        );
      case FORMATTING_ACTIONS.underline:
        return dispatchEdit(
          view,
          toggleInlineFormat(state, INLINE_FORMATS.underline)
        );
      case FORMATTING_ACTIONS.code:
        return dispatchEdit(
          view,
          toggleInlineFormat(state, INLINE_FORMATS.code)
        );
      case FORMATTING_ACTIONS.highlight:
        return dispatchEdit(
          view,
          toggleHighlight(state, shortcutHighlightColor(state))
        );
      case FORMATTING_ACTIONS.link:
        return dispatchEdit(
          view,
          insertLink(state, runtime.formattingLabels.linkUrlPlaceholder)
        );
      case FORMATTING_ACTIONS.heading1:
        return dispatchEdit(view, toggleHeading(state, 1));
      case FORMATTING_ACTIONS.heading2:
        return dispatchEdit(view, toggleHeading(state, 2));
      case FORMATTING_ACTIONS.heading3:
        return dispatchEdit(view, toggleHeading(state, 3));
      case FORMATTING_ACTIONS.bulletList:
        return dispatchEdit(view, toggleList(state, LIST_KINDS.bullet));
      case FORMATTING_ACTIONS.orderedList:
        return dispatchEdit(view, toggleList(state, LIST_KINDS.ordered));
      case FORMATTING_ACTIONS.taskList:
        return dispatchEdit(view, toggleList(state, LIST_KINDS.task));
      case FORMATTING_ACTIONS.quote:
        return dispatchEdit(view, toggleBlockquote(state));
      case FORMATTING_ACTIONS.codeBlock:
        return dispatchEdit(view, toggleCodeBlock(state));
      case FORMATTING_ACTIONS.divider:
        return dispatchEdit(view, insertHorizontalRule(state));
      case FORMATTING_ACTIONS.table:
        return dispatchEdit(
          view,
          insertTable(state, runtime.formattingLabels.tableHeader)
        );
      case FORMATTING_ACTIONS.wikilink: {
        const isEmpty = state.selection.main.empty;
        dispatchEdit(view, insertWikilink(state));
        if (isEmpty) {
          startCompletion(view);
        }
        return true;
      }
      case FORMATTING_ACTIONS.image:
        runtime.onRequestImage();
        return true;
      case FORMATTING_ACTIONS.toggleTask:
        return toggleTasksInSelection(view);
    }
  };
}

/**
 * The color `⌘⇧H` applies: the selection's own highlight color when it has
 * one (so the shortcut toggles it off instead of recoloring it), otherwise
 * the color last picked in the toolbar.
 */
export function shortcutHighlightColor(state: EditorState): HighlightColor {
  return activeHighlightColor(state) ?? getLastHighlightColor();
}

/**
 * The toolbar's swatch: highlights the selection in `color` (toggles it
 * off when it matches) and remembers `color` for `⌘⇧H`.
 */
export function highlightCommand(color: HighlightColor): Command {
  return view => {
    setLastHighlightColor(color);
    return dispatchEdit(view, toggleHighlight(view.state, color));
  };
}

/** Removes the highlight around the selection. */
export const removeHighlightCommand: Command = view =>
  dispatchEdit(view, removeHighlight(view.state));

/**
 * The toolbar's text color swatch: colors the selection's text in `color`
 * (toggles it off when it matches) and remembers `color`.
 */
export function textColorCommand(color: HighlightColor): Command {
  return view => {
    setLastTextColor(color);
    return dispatchEdit(view, toggleTextColor(view.state, color));
  };
}

/** Removes the text color around the selection. */
export const removeTextColorCommand: Command = view =>
  dispatchEdit(view, removeTextColor(view.state));

const SHORTCUT_ACTIONS: Partial<
  Record<FormattingShortcutId, FormattingAction>
> = {
  bold: FORMATTING_ACTIONS.bold,
  italic: FORMATTING_ACTIONS.italic,
  strike: FORMATTING_ACTIONS.strike,
  underline: FORMATTING_ACTIONS.underline,
  code: FORMATTING_ACTIONS.code,
  highlight: FORMATTING_ACTIONS.highlight,
  link: FORMATTING_ACTIONS.link,
  heading1: FORMATTING_ACTIONS.heading1,
  heading2: FORMATTING_ACTIONS.heading2,
  heading3: FORMATTING_ACTIONS.heading3,
  bulletList: FORMATTING_ACTIONS.bulletList,
  orderedList: FORMATTING_ACTIONS.orderedList,
  taskList: FORMATTING_ACTIONS.taskList,
  quote: FORMATTING_ACTIONS.quote,
  toggleTask: FORMATTING_ACTIONS.toggleTask
};

/**
 * Formatting keymap, above the default keymap so Cmd+I/Cmd+Enter win over
 * `selectParentSyntax`/`insertBlankLine`. Every chord prevents the default
 * so WebKit never runs its own rich-text command (Cmd+B/I/U) on the
 * contenteditable. Tab/Shift+Tab nest list items before the plain indent;
 * Enter on an empty list item ends the list.
 */
export function formattingKeymap(runtime: FormattingRuntime): Extension {
  const bindings = FORMATTING_SHORTCUTS.flatMap(shortcut => {
    const action = SHORTCUT_ACTIONS[shortcut.id];
    if (!action) {
      return [];
    }
    return [
      {
        key: shortcut.key,
        run: formattingCommand(action, runtime),
        preventDefault: action !== FORMATTING_ACTIONS.toggleTask
      }
    ];
  });
  return [
    // Above lang-markdown's Enter (list continuation), below an open menu.
    Prec.highest(
      keymap.of([
        {
          key: 'Enter',
          run: view =>
            completionStatus(view.state) === null &&
            dispatchEdit(view, exitEmptyListItem(view.state))
        }
      ])
    ),
    Prec.high(
      keymap.of([
        ...bindings,
        {
          key: 'Tab',
          run: view => dispatchEdit(view, indentListItems(view.state, 1)),
          shift: view => dispatchEdit(view, indentListItems(view.state, -1))
        }
      ])
    )
  ];
}

const SLASH_SHORTCUTS: Partial<Record<SlashCommandId, FormattingShortcutId>> = {
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  quote: 'quote'
};

/** The shortcut a `/` menu entry shows on its right (`⌥⌘1`), if any. */
export function slashDetail(
  id: SlashCommandId,
  isMac: boolean
): string | undefined {
  const shortcutId = SLASH_SHORTCUTS[id];
  const shortcut = shortcutId
    ? FORMATTING_SHORTCUTS.find(entry => entry.id === shortcutId)
    : undefined;
  return shortcut ? formatShortcutKey(shortcut.key, isMac) : undefined;
}

/**
 * `/` at the start of an otherwise empty line opens the block menu. Picking
 * a command removes the `/query` and applies it (one undo step); Escape
 * closes the menu and leaves the typed text.
 */
export function slashCompletionSource(
  runtime: FormattingRuntime,
  isMac: boolean
) {
  return (context: CompletionContext): CompletionResult | null => {
    const query = slashQueryAt(context.state, context.pos);
    if (!query) {
      return null;
    }
    const labels = runtime.formattingLabels;
    const options: Completion[] = SLASH_COMMANDS.map((id, index) => ({
      label: labels.slashCommands[id],
      detail: slashDetail(id, isMac),
      type: 'slash',
      boost: -index,
      apply: (
        view: EditorView,
        completion: Completion,
        _from: number,
        to: number
      ) => {
        const edit = applySlashCommand(
          view.state,
          { from: query.from, to },
          id,
          {
            tableHeader: labels.tableHeader,
            calloutPlaceholder: labels.calloutPlaceholder
          }
        );
        view.dispatch({
          changes: edit.changes,
          selection: edit.selection,
          scrollIntoView: true,
          userEvent: 'input.complete',
          annotations: pickedCompletion.of(completion)
        });
        if (id === SLASH_COMMAND_IDS.image) {
          runtime.onRequestImage();
        } else if (id === SLASH_COMMAND_IDS.database) {
          runtime.onRequestDatabase();
        } else if (id === SLASH_COMMAND_IDS.meeting) {
          runtime.onRequestMeeting();
        } else if (id === SLASH_COMMAND_IDS.wikilink) {
          startCompletion(view);
        }
      }
    }));
    return {
      from: query.from + 1,
      to: context.pos,
      options,
      validFor: /^[\p{L}\p{N}-]*$/u
    };
  };
}
