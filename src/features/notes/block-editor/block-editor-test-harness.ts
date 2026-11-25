import { Editor, getSchema } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { buildLinkTitleIndex } from '../model/link-resolution';
import type { LinkTitleIndex } from '../model/link-resolution';
import { noteMessages } from '../messages';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './extensions/block-editor-runtime';
import type { BlockEditorRuntime } from './extensions/block-editor-runtime';
import { currentMarkdown } from './extensions/markdown-sync';
import { loadBlockDocument } from './markdown/block-document';

/**
 * Test support for the block editor's behaviour tests: an editor attached
 * to the (happy-dom) document with the app's copy, and input helpers that
 * go through ProseMirror's own key and text handlers (the path a key press
 * takes). Used by tests only.
 */

const schema = getSchema(createBlockEditorExtensions());
const editors: Editor[] = [];

export const TEST_TITLES = buildLinkTitleIndex([
  { id: 'n1', title: 'Plan', createdAt: 1 },
  { id: 'n2', title: 'Planning', createdAt: 2 }
]);

/** A runtime with the app's copy; callbacks do nothing unless overridden. */
export function testRuntime(
  overrides: Partial<BlockEditorRuntime> = {}
): BlockEditorRuntime {
  const formatting = noteMessages.formatting;
  return {
    ...HEADLESS_BLOCK_EDITOR_RUNTIME,
    codeBlock: noteMessages.codeBlock,
    formattingLabels: {
      tableHeader: formatting.tableHeader,
      calloutPlaceholder: noteMessages.callout.placeholder,
      linkUrlPlaceholder: formatting.linkUrlPlaceholder,
      slashCommands: formatting.slashCommands
    },
    ...overrides
  };
}

export function openTestEditor(
  markdown: string,
  options: { runtime?: BlockEditorRuntime; linkIndex?: LinkTitleIndex } = {}
): Editor {
  const loaded = loadBlockDocument(markdown, schema);
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createBlockEditorExtensions({
      initialMarkdown: loaded.segmented,
      runtime: options.runtime ?? testRuntime(),
      linkIndex: options.linkIndex ?? TEST_TITLES
    }),
    content: { type: 'doc', content: loaded.content }
  });
  editors.push(editor);
  return editor;
}

/** Destroys every editor opened by the current test. */
export function destroyTestEditors(): void {
  while (editors.length > 0) {
    const editor = editors.pop();
    editor?.view.dom.parentElement?.remove();
    editor?.destroy();
  }
}

export function markdownOf(editor: Editor): string | null {
  return currentMarkdown(editor.state);
}

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|[oa]d)/.test(navigator.platform);

export interface KeyModifiers {
  isMod?: boolean;
  isShift?: boolean;
  isAlt?: boolean;
  isCtrl?: boolean;
}

/** A key press as ProseMirror's keydown handler receives it; `true` when handled. */
export function press(
  editor: Editor,
  key: string,
  modifiers: KeyModifiers = {}
): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: Boolean(modifiers.isMod) && isMac,
    ctrlKey: (Boolean(modifiers.isMod) && !isMac) || Boolean(modifiers.isCtrl),
    shiftKey: Boolean(modifiers.isShift),
    altKey: Boolean(modifiers.isAlt),
    bubbles: true,
    cancelable: true
  });
  const { view } = editor;
  return Boolean(
    view.someProp('handleKeyDown', handler => handler(view, event))
  );
}

/** Typing, one character at a time, through the text input handler. */
export function type(editor: Editor, text: string): void {
  for (const character of text) {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const insert = () => view.state.tr.insertText(character, from, to);
    const isHandled = view.someProp('handleTextInput', handler =>
      handler(view, from, to, character, insert)
    );
    if (!isHandled) {
      view.dispatch(insert());
    }
  }
}

/** Backspace, through the key handlers, else ProseMirror's default. */
export function backspace(editor: Editor): void {
  if (press(editor, 'Backspace')) {
    return;
  }
  const { state } = editor;
  const { from, to, empty } = state.selection;
  editor.view.dispatch(
    empty ? state.tr.delete(from - 1, from) : state.tr.delete(from, to)
  );
}

function textRange(editor: Editor, text: string): { from: number; to: number } {
  let range: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, position) => {
    if (range === null && node.isText && node.text?.includes(text)) {
      const from = position + (node.text?.indexOf(text) ?? 0);
      range = { from, to: from + text.length };
    }
  });
  if (!range) {
    throw new Error(`No text "${text}"`);
  }
  return range;
}

export function selectText(editor: Editor, text: string): void {
  const { from, to } = textRange(editor, text);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from, to)
    )
  );
}

/** Puts the caret `offset` characters into the first occurrence of `text`. */
export function caretIn(editor: Editor, text: string, offset: number): void {
  const { from } = textRange(editor, text);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from + offset)
    )
  );
}

export function caretAtEnd(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc))
  );
}

export function caretAtStart(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc))
  );
}

/** The editor's (or its pane's) element matching `selector`. */
export function elementIn<TElement extends Element>(
  editor: Editor,
  selector: string
): TElement {
  const found = (
    editor.view.dom.parentElement ?? editor.view.dom
  ).querySelector<TElement>(selector);
  if (!found) {
    throw new Error(`No ${selector}`);
  }
  return found;
}
