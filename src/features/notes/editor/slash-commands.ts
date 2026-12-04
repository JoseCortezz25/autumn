import { ChangeSet, EditorSelection } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import {
  LIST_KINDS,
  insertCallout,
  insertHorizontalRule,
  insertTable,
  insertTableOfContents,
  insertWikilink,
  isInsideCode,
  toggleBlockquote,
  toggleCodeBlock,
  toggleHeading,
  toggleList
} from './formatting-transforms';
import type { FormattingEdit } from './formatting-transforms';

/**
 * Pure part of the `/` command menu: where a `/query` is, and how picking a
 * command rewrites the document (the `/query` text is removed and the block
 * transform applied, as one change).
 */

export const SLASH_COMMAND_IDS = {
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  quote: 'quote',
  codeBlock: 'codeBlock',
  table: 'table',
  divider: 'divider',
  tableOfContents: 'tableOfContents',
  image: 'image',
  wikilink: 'wikilink',
  database: 'database',
  meeting: 'meeting',
  callout: 'callout'
} as const;

export type SlashCommandId =
  (typeof SLASH_COMMAND_IDS)[keyof typeof SLASH_COMMAND_IDS];

/** Menu order. */
export const SLASH_COMMANDS: ReadonlyArray<SlashCommandId> =
  Object.values(SLASH_COMMAND_IDS);

export interface SlashQuery {
  /** Position of the `/`. */
  from: number;
  /** End of the query (the caret). */
  to: number;
  query: string;
}

/** A line holding only `/query` before the caret (leading spaces/tabs allowed). */
export const SLASH_PATTERN = /^[ \t]*\/([\p{L}\p{N}-]*)$/u;

/**
 * The `/query` before `pos` when it is the only thing on its line (leading
 * whitespace allowed) and not inside code; `null` otherwise.
 */
export function slashQueryAt(
  state: EditorState,
  pos: number
): SlashQuery | null {
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const after = line.text.slice(pos - line.from);
  const match = SLASH_PATTERN.exec(before);
  if (!match || after.trim() !== '') {
    return null;
  }
  const from = pos - match[1].length - 1;
  if (isInsideCode(state, from)) {
    return null;
  }
  return { from, to: pos, query: match[1] };
}

export interface SlashCommandOptions {
  tableHeader: (column: number) => string;
  /** Body placeholder of a new callout. */
  calloutPlaceholder: string;
}

function transformFor(
  id: SlashCommandId,
  state: EditorState,
  options: SlashCommandOptions
): FormattingEdit | null {
  switch (id) {
    case SLASH_COMMAND_IDS.heading1:
      return toggleHeading(state, 1);
    case SLASH_COMMAND_IDS.heading2:
      return toggleHeading(state, 2);
    case SLASH_COMMAND_IDS.heading3:
      return toggleHeading(state, 3);
    case SLASH_COMMAND_IDS.bulletList:
      return toggleList(state, LIST_KINDS.bullet);
    case SLASH_COMMAND_IDS.orderedList:
      return toggleList(state, LIST_KINDS.ordered);
    case SLASH_COMMAND_IDS.taskList:
      return toggleList(state, LIST_KINDS.task);
    case SLASH_COMMAND_IDS.quote:
      return toggleBlockquote(state);
    case SLASH_COMMAND_IDS.codeBlock:
      return toggleCodeBlock(state);
    case SLASH_COMMAND_IDS.table:
      return insertTable(state, options.tableHeader);
    case SLASH_COMMAND_IDS.divider:
      return insertHorizontalRule(state);
    case SLASH_COMMAND_IDS.tableOfContents:
      return insertTableOfContents(state);
    case SLASH_COMMAND_IDS.wikilink:
      return insertWikilink(state);
    case SLASH_COMMAND_IDS.image:
      // The image itself arrives later through the file picker.
      return null;
    case SLASH_COMMAND_IDS.database:
    case SLASH_COMMAND_IDS.meeting:
      // Created asynchronously; the editor inserts its block.
      return null;
    case SLASH_COMMAND_IDS.callout:
      return insertCallout(state, options.calloutPlaceholder);
  }
}

/**
 * Removes the `/query` at `span` and applies command `id` on the emptied
 * line, composed into a single change (one undo step).
 */
export function applySlashCommand(
  state: EditorState,
  span: { from: number; to: number },
  id: SlashCommandId,
  options: SlashCommandOptions
): FormattingEdit {
  const removal = ChangeSet.of(
    { from: span.from, to: span.to },
    state.doc.length
  );
  const cleared = state.update({
    changes: removal,
    selection: EditorSelection.cursor(span.from)
  }).state;
  const edit = transformFor(id, cleared, options);
  if (!edit) {
    return { changes: removal, selection: cleared.selection };
  }
  return {
    changes: removal.compose(edit.changes),
    selection: edit.selection
  };
}
