import { EditorSelection, EditorState as SourceState } from '@codemirror/state';
import type {
  ChangeSet,
  Extension,
  StateCommand,
  Transaction as SourceTransaction
} from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { resolveCodeLanguage } from '../editor/code-languages';
import { highlightSyntax } from '../editor/highlight-syntax';
import { underlineSyntax } from '../editor/underline-syntax';
import { BLOCK_NODES } from './extensions/block-schema';

/**
 * Text blocks of the block editor that hold source text, not rich text:
 * fenced code and `markdownSource` (Markdown kept as text). In the Live
 * editor both are plain lines of the note, so its keys and formatting
 * commands edit their characters (`⌘B` writes `**` inside code, Enter
 * continues a list in Markdown source). This bridge runs those very
 * CodeMirror commands on the block's text, with the Markdown around it that
 * Live would see (a code block's fences), and applies the resulting change
 * to the block: the same bytes as Live, one transaction.
 */

/** A CodeMirror text change and the selection after it. */
export interface SourceEdit {
  changes: ChangeSet;
  selection: EditorSelection;
}

/** A Live-editor transform over a CodeMirror state (`null`: does not apply). */
export type SourceTransform = (state: SourceState) => SourceEdit | null;

/** Where the selection's source block sits, and its CodeMirror state. */
export interface SourceContext {
  state: SourceState;
  /** Document position where the block's text starts. */
  start: number;
  /** Length of the Markdown written before the text (a code fence line). */
  prefixLength: number;
  textLength: number;
}

/** The note dialect, as the Live editor parses it (code languages nested). */
const SOURCE_EXTENSIONS: Extension = [
  SourceState.lineSeparator.of('\n'),
  markdown({
    base: markdownLanguage,
    completeHTMLTags: false,
    codeLanguages: resolveCodeLanguage,
    extensions: [highlightSyntax, underlineSyntax]
  })
];

/** Whether `state`'s selection lies in one source-text block. */
export function isInSourceBlock(state: EditorState): boolean {
  const { $from, $to } = state.selection;
  return $from.parent.type.spec.code === true && $from.sameParent($to);
}

/** The CodeMirror view of the selection's source block, or `null`. */
export function sourceContextOf(state: EditorState): SourceContext | null {
  if (!isInSourceBlock(state)) {
    return null;
  }
  const { $from, anchor, head } = state.selection;
  const block = $from.parent;
  const start = $from.start();
  const text = block.textContent;
  let prefix = '';
  let suffix = '';
  if (block.type.name === BLOCK_NODES.codeBlock) {
    const fence =
      typeof block.attrs.fence === 'string' && block.attrs.fence !== ''
        ? block.attrs.fence
        : '```';
    const info = typeof block.attrs.info === 'string' ? block.attrs.info : '';
    prefix = `${fence}${info}\n`;
    suffix = `\n${fence}`;
  }
  const toSource = (position: number) => prefix.length + position - start;
  return {
    state: SourceState.create({
      doc: `${prefix}${text}${suffix}`,
      selection: EditorSelection.single(toSource(anchor), toSource(head)),
      extensions: SOURCE_EXTENSIONS
    }),
    start,
    prefixLength: prefix.length,
    textLength: text.length
  };
}

/**
 * Applies `edit` (made on `context.state`) to the block. `null` when it
 * would touch the Markdown around the text (a fence): nothing is done.
 */
export function sourceEditTransaction(
  state: EditorState,
  context: SourceContext,
  edit: SourceEdit
): Transaction | null {
  const { start, prefixLength, textLength } = context;
  const changes: Array<{ from: number; to: number; text: string }> = [];
  let isOutside = false;
  edit.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (fromA < prefixLength || toA > prefixLength + textLength) {
      isOutside = true;
      return;
    }
    changes.push({
      from: start + fromA - prefixLength,
      to: start + toA - prefixLength,
      text: inserted.toString()
    });
  });
  if (isOutside) {
    return null;
  }
  const transaction = state.tr;
  for (const change of changes.reverse()) {
    if (change.text === '') {
      transaction.delete(change.from, change.to);
    } else {
      transaction.insertText(change.text, change.from, change.to);
    }
  }
  // The text's new length: the Markdown around it is unchanged.
  const end =
    start + edit.changes.newLength - (edit.changes.length - textLength);
  const toDocument = (position: number) =>
    Math.min(end, Math.max(start, start + position - prefixLength));
  const { main } = edit.selection;
  return transaction.setSelection(
    TextSelection.create(
      transaction.doc,
      toDocument(main.anchor),
      toDocument(main.head)
    )
  );
}

/**
 * Runs a Live-editor transform on the selection's source block. `false`
 * when the selection is not in one, or the transform does not apply.
 */
export function runSourceTransform(
  state: EditorState,
  dispatch: ((transaction: Transaction) => void) | undefined,
  transform: SourceTransform
): boolean {
  const context = sourceContextOf(state);
  if (!context) {
    return false;
  }
  const edit = transform(context.state);
  if (!edit) {
    return false;
  }
  const transaction = sourceEditTransaction(state, context, edit);
  if (!transaction) {
    return false;
  }
  if (dispatch && transaction.docChanged) {
    dispatch(transaction.scrollIntoView());
  } else if (dispatch && !transaction.selection.eq(state.selection)) {
    dispatch(transaction);
  }
  return true;
}

/**
 * A CodeMirror command (`insertNewlineAndIndent`, `indentMore`…) as a
 * transform: the first of `commands` that applies wins.
 */
export function sourceCommands(
  ...commands: ReadonlyArray<StateCommand>
): SourceTransform {
  return state => {
    for (const command of commands) {
      const holder: { transaction: SourceTransaction | null } = {
        transaction: null
      };
      const isHandled = command({
        state,
        dispatch: transaction => {
          holder.transaction = transaction;
        }
      });
      const { transaction } = holder;
      if (isHandled && transaction) {
        return {
          changes: transaction.changes,
          selection: transaction.newSelection
        };
      }
    }
    return null;
  };
}
