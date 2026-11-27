// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { currentMarkdown } from './extensions/markdown-sync';
import { loadBlockDocument } from './markdown/block-document';

/**
 * Keyboard behaviour of the block editor through ProseMirror's own key and
 * text input handlers (the same path a key press takes): typing, Enter,
 * Markdown shortcuts (input rules) and the app's formatting shortcuts, each
 * checked on the Markdown the note is saved with.
 */

const schema = getSchema(createBlockEditorExtensions());
const editors: Editor[] = [];

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

function openEditor(markdown: string): Editor {
  const loaded = loadBlockDocument(markdown, schema);
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: createBlockEditorExtensions({
      initialMarkdown: loaded.segmented
    }),
    content: { type: 'doc', content: loaded.content }
  });
  editors.push(editor);
  return editor;
}

function markdownOf(editor: Editor): string | null {
  return currentMarkdown(editor.state);
}

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|[oa]d)/.test(navigator.platform);

interface Modifiers {
  isMod?: boolean;
  isShift?: boolean;
  isAlt?: boolean;
}

/** A key press as ProseMirror's keydown handler receives it. */
function press(editor: Editor, key: string, modifiers: Modifiers = {}): void {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: Boolean(modifiers.isMod) && isMac,
    ctrlKey: Boolean(modifiers.isMod) && !isMac,
    shiftKey: Boolean(modifiers.isShift),
    altKey: Boolean(modifiers.isAlt),
    bubbles: true,
    cancelable: true
  });
  const { view } = editor;
  const isHandled = view.someProp('handleKeyDown', handler =>
    handler(view, event)
  );
  if (!isHandled && key === 'Enter') {
    throw new Error('Enter was not handled');
  }
}

/** Typing, one character at a time, through the text input handler. */
function type(editor: Editor, text: string): void {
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

function selectText(editor: Editor, text: string): void {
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
  const { from, to } = range;
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, from, to)
    )
  );
}

function caretAtEnd(editor: Editor): void {
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc))
  );
}

describe('typing', () => {
  it('types into an empty note', () => {
    const editor = openEditor('');
    type(editor, 'Hello world');
    expect(markdownOf(editor)).toBe('Hello world');
  });

  it('Enter starts a new block, written after a blank line', () => {
    const editor = openEditor('First\n');
    caretAtEnd(editor);
    press(editor, 'Enter');
    type(editor, 'Second');
    expect(markdownOf(editor)).toBe('First\n\nSecond\n');
  });

  it('Enter twice leaves an empty line between the blocks', () => {
    const editor = openEditor('First\n');
    caretAtEnd(editor);
    press(editor, 'Enter');
    press(editor, 'Enter');
    type(editor, 'Third');
    expect(markdownOf(editor)).toBe('First\n\n\nThird\n');
  });

  it('Shift+Enter is a line break inside the paragraph', () => {
    const editor = openEditor('one\n');
    caretAtEnd(editor);
    press(editor, 'Enter', { isShift: true });
    type(editor, 'two');
    expect(markdownOf(editor)).toBe('one\ntwo\n');
  });
});

describe('Markdown shortcuts while typing', () => {
  it.each([
    ['# ', 'Title', '# Title'],
    ['### ', 'Small', '### Small'],
    ['- ', 'item', '- item'],
    ['1. ', 'first', '1. first'],
    ['> ', 'quoted', '> quoted'],
    ['[ ] ', 'todo', '- [ ] todo']
  ])('"%s" then text', (prefix, text, expected) => {
    const editor = openEditor('');
    type(editor, prefix);
    type(editor, text);
    expect(markdownOf(editor)).toBe(expected);
  });

  it.each([
    ['**bold**', '**bold**'],
    ['*italic*', '*italic*'],
    ['~~gone~~', '~~gone~~'],
    ['`code`', '`code`'],
    ['==marked==', '==marked=='],
    ['++under++', '++under++']
  ])('%s becomes a mark', (typed, expected) => {
    const editor = openEditor('');
    type(editor, `a ${typed}`);
    expect(markdownOf(editor)).toBe(`a ${expected}`);
    expect(editor.state.doc.firstChild?.childCount).toBe(2);
  });

  it('continues a list with Enter and leaves it with Enter on an empty item', () => {
    const editor = openEditor('');
    type(editor, '- one');
    press(editor, 'Enter');
    type(editor, 'two');
    press(editor, 'Enter');
    press(editor, 'Enter');
    type(editor, 'after');
    expect(markdownOf(editor)).toBe('- one\n- two\n\nafter');
  });

  it('nests a list item with Tab', () => {
    const editor = openEditor('- one\n- two\n');
    caretAtEnd(editor);
    press(editor, 'Tab');
    expect(markdownOf(editor)).toBe('- one\n  - two\n');
  });
});

describe('formatting shortcuts', () => {
  it.each([
    ['b', {}, '**word**'],
    ['i', {}, '*word*'],
    ['x', { isShift: true }, '~~word~~'],
    ['u', {}, '++word++'],
    ['c', { isShift: true }, '`word`'],
    ['h', { isShift: true }, '==word==']
  ])('⌘%s', (key, modifiers, expected) => {
    const editor = openEditor('a word here\n');
    selectText(editor, 'word');
    press(editor, key, { isMod: true, ...modifiers });
    expect(markdownOf(editor)).toBe(`a ${expected} here\n`);
  });

  it('⌘⌥1 and ⌘⌥2 set and toggle headings', () => {
    const editor = openEditor('Intro\n');
    caretAtEnd(editor);
    press(editor, '1', { isMod: true, isAlt: true });
    expect(markdownOf(editor)).toBe('# Intro\n');
    press(editor, '2', { isMod: true, isAlt: true });
    expect(markdownOf(editor)).toBe('## Intro\n');
    press(editor, '2', { isMod: true, isAlt: true });
    expect(markdownOf(editor)).toBe('Intro\n');
  });

  it('⌘⇧8 / ⌘⇧7 / ⌘⇧9 / ⌘⇧. make lists and quotes', () => {
    const cases: Array<[string, string]> = [
      ['8', '- line\n'],
      ['7', '1. line\n'],
      ['9', '- [ ] line\n'],
      ['.', '> line\n']
    ];
    for (const [key, expected] of cases) {
      const editor = openEditor('line\n');
      caretAtEnd(editor);
      press(editor, key, { isMod: true, isShift: true });
      expect(markdownOf(editor)).toBe(expected);
    }
  });

  it('⌘Enter toggles the task under the caret', () => {
    const editor = openEditor('- [ ] a\n- [ ] b\n');
    caretAtEnd(editor);
    press(editor, 'Enter', { isMod: true });
    expect(markdownOf(editor)).toBe('- [ ] a\n- [x] b\n');
    press(editor, 'Enter', { isMod: true });
    expect(markdownOf(editor)).toBe('- [ ] a\n- [ ] b\n');
  });

  it('undo after a shortcut restores the exact source', () => {
    const source = '* star\n\nsome __strong__ text\n';
    const editor = openEditor(source);
    selectText(editor, 'some');
    press(editor, 'i', { isMod: true });
    expect(markdownOf(editor)).toBe('* star\n\n*some* __strong__ text\n');
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe(source);
  });
});
