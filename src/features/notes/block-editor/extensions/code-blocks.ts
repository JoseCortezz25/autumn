import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import {
  indentLess,
  indentMore,
  insertNewlineAndIndent
} from '@codemirror/commands';
import { countColumn, EditorSelection } from '@codemirror/state';
import { getIndentUnit } from '@codemirror/language';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkup
} from '@codemirror/lang-markdown';
import { highlightTree } from '@lezer/highlight';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { NOTE_HIGHLIGHTERS } from '../../editor/code-highlighters';
import { codeInfoWord, resolveCodeLanguage } from '../../editor/code-languages';
import {
  exitEmptyListItem,
  indentListItems
} from '../../editor/formatting-transforms';
import type { FormattingEdit } from '../../editor/formatting-transforms';
import { COPY_FEEDBACK_MS } from '../../editor/image-frame';
import { runSourceTransform, sourceCommands } from '../source-text-bridge';
import type { SourceTransform } from '../source-text-bridge';
import type { BlockEditorRuntime } from './block-editor-runtime';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './block-editor-runtime';
import { BLOCK_NODES } from './block-schema';

/**
 * Fenced code blocks as in the Live editor:
 * - syntax colors from the same lezer grammars (`code-languages.ts`,
 *   loaded lazily) and the same token classes and stylesheet rules
 *   (`code-highlighters.ts`); unknown languages stay plain monospace;
 * - the language label in the top row, and a Copy button at its right
 *   (shown on hover or keyboard focus) that copies the body only and
 *   reports "Copied" / "Copy failed" for a moment;
 * - inside the block (and in Markdown kept as source), Enter, Tab,
 *   Shift+Tab and Backspace run Live's own commands on the text
 *   (`source-text-bridge.ts`): new lines are indented by the language,
 *   Tab indents the line by two spaces, Backspace removes an indent unit.
 */

/** The language a code block names (its info string, or an edited language). */
function languageOf(node: ProseMirrorNode): string {
  const language: unknown = node.attrs.language;
  if (typeof language === 'string' && language !== '') {
    return language;
  }
  const info: unknown = node.attrs.info;
  return typeof info === 'string' ? codeInfoWord(info) : '';
}

function isIndented(node: ProseMirrorNode): boolean {
  return node.attrs.indented === true;
}

/* ------------------------------------------------------------------ */
/* Syntax colors                                                       */
/* ------------------------------------------------------------------ */

interface CodeToken {
  from: number;
  to: number;
  className: string;
}

/** Tokens per code block node (an untouched block keeps its node object). */
const tokenCache = new WeakMap<ProseMirrorNode, ReadonlyArray<CodeToken>>();

/** The tokens of `node`, or `null` while its grammar is loading. */
function tokensOf(
  node: ProseMirrorNode,
  onLoaded: () => void
): ReadonlyArray<CodeToken> | null {
  const cached = tokenCache.get(node);
  if (cached) {
    return cached;
  }
  const description = resolveCodeLanguage(languageOf(node));
  if (!description) {
    return [];
  }
  const support = description.support;
  if (!support) {
    void description.load().then(onLoaded, () => undefined);
    return null;
  }
  const tokens: CodeToken[] = [];
  const tree = support.language.parser.parse(node.textContent);
  highlightTree(tree, NOTE_HIGHLIGHTERS, (from, to, className) => {
    tokens.push({ from, to, className });
  });
  tokenCache.set(node, tokens);
  return tokens;
}

export const codeHighlightKey = new PluginKey<DecorationSet>('codeHighlight');

const GRAMMAR_LOADED = 'grammar-loaded';

function buildCodeDecorations(
  doc: ProseMirrorNode,
  onLoaded: () => void,
  runtime: BlockEditorRuntime
): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name !== BLOCK_NODES.codeBlock) {
      return !node.isTextblock && !node.isAtom;
    }
    if (isIndented(node)) {
      // Indented code has no fence row in Live: no copy button, no colors.
      return false;
    }
    const info: unknown = node.attrs.info;
    const name =
      (typeof info === 'string' ? codeInfoWord(info) : '') || languageOf(node);
    decorations.push(
      Decoration.widget(
        position + 1,
        (view, getPos) => createCodeHeader(view, getPos, runtime, name),
        {
          side: -1,
          key: `code-copy:${name}`,
          ignoreSelection: true,
          stopEvent: () => true
        }
      )
    );
    for (const token of tokensOf(node, onLoaded) ?? []) {
      decorations.push(
        Decoration.inline(position + 1 + token.from, position + 1 + token.to, {
          class: token.className
        })
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/* ------------------------------------------------------------------ */
/* Copy button                                                         */
/* ------------------------------------------------------------------ */

/**
 * The top row of a fenced block (where Live shows the opening fence): a
 * widget at the start of the code, laid over the block's top padding, with
 * the Copy button at its right. It copies the block's current body (no
 * fences, no info string, no trailing line break).
 */
function createCodeHeader(
  view: EditorView,
  getPos: () => number | undefined,
  runtime: BlockEditorRuntime,
  name: string
): HTMLElement {
  const header = document.createElement('span');
  header.className = 'block-editor__code-header';
  header.contentEditable = 'false';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'block-editor__code-copy';
  button.setAttribute('aria-live', 'polite');
  const labels = runtime.codeBlock;
  button.setAttribute(
    'aria-label',
    labels.copyLabel(name || labels.languageFallback)
  );
  button.textContent = labels.copy;
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', event => {
    event.preventDefault();
    const position = getPos();
    const block =
      position === undefined ? null : view.state.doc.resolve(position).parent;
    const code =
      block?.type.name === BLOCK_NODES.codeBlock ? block.textContent : '';
    void navigator.clipboard
      .writeText(code)
      .then(
        () => runtime.codeBlock.copied,
        () => runtime.codeBlock.copyFailed
      )
      .then(message => {
        if (feedbackTimer !== null) {
          clearTimeout(feedbackTimer);
        }
        button.textContent = message;
        feedbackTimer = setTimeout(() => {
          feedbackTimer = null;
          button.textContent = runtime.codeBlock.copy;
        }, COPY_FEEDBACK_MS);
      });
  });
  header.append(button);
  return header;
}

/* ------------------------------------------------------------------ */
/* Keys inside source text                                             */
/* ------------------------------------------------------------------ */

function fromEdit(
  transform: (state: Parameters<SourceTransform>[0]) => FormattingEdit | null
): SourceTransform {
  return state => {
    const edit = transform(state);
    return edit ? { changes: edit.changes, selection: edit.selection } : null;
  };
}

function firstOf(
  ...transforms: ReadonlyArray<SourceTransform>
): SourceTransform {
  return state => {
    for (const transform of transforms) {
      const edit = transform(state);
      if (edit) {
        return edit;
      }
    }
    return null;
  };
}

/**
 * Backspace in a line's leading spaces deletes back to the previous indent
 * column (CodeMirror's `deleteCharBackward`); elsewhere the editor deletes
 * one character, as CodeMirror does.
 */
const deleteIndentBackward: SourceTransform = state => {
  const { main } = state.selection;
  if (!main.empty) {
    return null;
  }
  const line = state.doc.lineAt(main.head);
  const before = line.text.slice(0, main.head - line.from);
  if (
    main.head === line.from ||
    /[^ \t]/.test(before) ||
    before.endsWith('\t')
  ) {
    return null;
  }
  const unit = getIndentUnit(state);
  const drop = countColumn(before, state.tabSize) % unit || unit;
  let target = main.head;
  for (
    let index = 0;
    index < drop && before[before.length - 1 - index] === ' ';
    index += 1
  ) {
    target -= 1;
  }
  const changes = state.changes({ from: target, to: main.head });
  return { changes, selection: EditorSelection.single(target) };
};

/** Live's Enter, Tab, Shift+Tab and Backspace (its keymaps, in order). */
const SOURCE_KEYS: Record<string, SourceTransform> = {
  Enter: firstOf(
    fromEdit(exitEmptyListItem),
    sourceCommands(insertNewlineContinueMarkup, insertNewlineAndIndent)
  ),
  Tab: firstOf(
    fromEdit(state => indentListItems(state, 1)),
    sourceCommands(indentMore)
  ),
  'Shift-Tab': firstOf(
    fromEdit(state => indentListItems(state, -1)),
    sourceCommands(indentLess)
  ),
  Backspace: firstOf(sourceCommands(deleteMarkupBackward), deleteIndentBackward)
};

function runSourceKey(editor: Editor, key: string): boolean {
  const transform = SOURCE_KEYS[key];
  return Boolean(
    transform &&
    runSourceTransform(
      editor.state,
      (transaction: Transaction) => editor.view.dispatch(transaction),
      transform
    )
  );
}

/** Syntax colors, copy buttons and Live's keys for code and Markdown source. */
export const CodeBlocks = Extension.create<{ runtime: BlockEditorRuntime }>({
  name: 'codeBlocks',

  // Before the code block's own Enter/Backspace and the list keys.
  priority: 1050,

  addOptions() {
    return { runtime: HEADLESS_BLOCK_EDITOR_RUNTIME };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => runSourceKey(editor, 'Enter'),
      Tab: () => runSourceKey(editor, 'Tab'),
      'Shift-Tab': () => runSourceKey(editor, 'Shift-Tab'),
      Backspace: () => runSourceKey(editor, 'Backspace')
    };
  },

  addProseMirrorPlugins() {
    const { runtime } = this.options;
    let viewRef: EditorView | null = null;
    const onLoaded = () => {
      viewRef?.dispatch(
        viewRef.state.tr.setMeta(codeHighlightKey, GRAMMAR_LOADED)
      );
    };
    return [
      new Plugin<DecorationSet>({
        key: codeHighlightKey,
        state: {
          init: (_config, state: EditorState) =>
            buildCodeDecorations(state.doc, onLoaded, runtime),
          apply: (transaction, value) =>
            transaction.docChanged || transaction.getMeta(codeHighlightKey)
              ? buildCodeDecorations(transaction.doc, onLoaded, runtime)
              : value
        },
        props: {
          decorations: state => codeHighlightKey.getState(state)
        },
        view: view => {
          viewRef = view;
          return {
            destroy: () => {
              if (viewRef === view) {
                viewRef = null;
              }
            }
          };
        }
      })
    ];
  }
});
