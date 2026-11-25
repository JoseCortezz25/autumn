// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import {
  ensureSyntaxTree,
  highlightingFor,
  syntaxTree
} from '@codemirror/language';
import { highlightTree } from '@lezer/highlight';
import { insertNewlineAndIndent } from '@codemirror/commands';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { resolveCodeLanguage } from '../editor/code-languages';
import { createMarkdownEditorSetup } from '../editor/markdown-editor-setup';
import { noteMessages } from '../messages';
import {
  backspace,
  caretIn,
  destroyTestEditors,
  elementIn,
  markdownOf,
  openTestEditor,
  press,
  type
} from './block-editor-test-harness';

/**
 * Code blocks in the block editor: the Live editor's syntax colors (same
 * grammars, same token classes), the copy button, and Live's keys inside
 * the block (Enter indents by the language, Tab / Shift+Tab, Backspace
 * over an indent unit).
 */

afterEach(destroyTestEditors);

/** `text:classes` of every token the Live editor colors in a fenced block. */
async function liveTokens(info: string, code: string): Promise<string[]> {
  await resolveCodeLanguage(info)?.load();
  const doc = `\`\`\`${info}\n${code}\n\`\`\`\n`;
  const { state } = createMarkdownEditorSetup({
    doc,
    isLivePreview: true,
    ariaLabel: '',
    placeholderText: '',
    linkIndex: new Map() as never,
    styleNonce: null,
    bridge: {} as never
  });
  const tree =
    ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state);
  const start = info.length + 4;
  const tokens: string[] = [];
  highlightTree(
    tree,
    { style: tags => highlightingFor(state, tags) },
    (from, to, classes) => {
      if (from >= start && to <= start + code.length) {
        tokens.push(`${doc.slice(from, to)}:${classes}`);
      }
    },
    start,
    start + code.length
  );
  return tokens;
}

/** The note after Enter at the end of `line` in the Live editor (its keymap order). */
async function liveEnter(info: string, line: string): Promise<string> {
  await resolveCodeLanguage(info)?.load();
  const doc = `\`\`\`${info}\n${line}\n\`\`\`\n`;
  const { state } = createMarkdownEditorSetup({
    doc,
    isLivePreview: true,
    ariaLabel: '',
    placeholderText: '',
    linkIndex: new Map() as never,
    styleNonce: null,
    bridge: {} as never
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const caret = info.length + 4 + line.length;
  let next = state.update({ selection: { anchor: caret } }).state;
  for (const command of [insertNewlineContinueMarkup, insertNewlineAndIndent]) {
    if (command({ state: next, dispatch: tr => (next = tr.state) })) {
      break;
    }
  }
  return next.doc.toString();
}

/** `text:classes` of every colored span in the block editor's code block. */
function blockTokens(editor: Editor): string[] {
  return [...elementIn(editor, 'pre code').querySelectorAll('span[class]')]
    .filter(span => span.className.startsWith('tok-'))
    .map(span => `${span.textContent}:${span.className}`);
}

async function openCode(info: string, code: string): Promise<Editor> {
  await resolveCodeLanguage(info)?.load();
  return openTestEditor(`\`\`\`${info}\n${code}\n\`\`\`\n`);
}

describe('syntax colors (P-CODE-03)', () => {
  it.each([
    ['ts', 'const x: number = f(1); // note'],
    ['py', 'def f(a):\n    return "s"  # c'],
    ['rs title="x"', 'fn main() { let v = 2; }'],
    ['golang', 'func f() { return nil }']
  ])('%s is colored exactly like Live', async (info, code) => {
    const editor = await openCode(info, code);
    const tokens = blockTokens(editor);
    expect(tokens.length).toBeGreaterThan(3);
    expect(tokens).toEqual(await liveTokens(info, code));
  });

  it('an unknown language stays plain', async () => {
    const editor = await openCode('unknownlang', 'let x = 1');
    expect(blockTokens(editor)).toEqual([]);
  });

  it('colors a block once its grammar has loaded', async () => {
    const editor = openTestEditor('```kotlin\nval a = 1\n```\n');
    await resolveCodeLanguage('kotlin')?.load();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(blockTokens(editor).length).toBeGreaterThan(0);
  });
});

describe('copy button (P-CODE-04, P-A11Y-06)', () => {
  it('is named after the language and copies only the body', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true
    });
    try {
      const editor = await openCode('Python', 'print(1)\nprint(2)');
      const button = elementIn<HTMLButtonElement>(
        editor,
        '.block-editor__code-copy'
      );
      expect(button.getAttribute('aria-label')).toBe('Copy python code');
      expect(button.getAttribute('aria-live')).toBe('polite');
      expect(button.textContent).toBe(noteMessages.codeBlock.copy);
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(writeText).toHaveBeenCalledWith('print(1)\nprint(2)');
      expect(button.textContent).toBe(noteMessages.codeBlock.copied);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('says "plain text" without a language; indented code has none', () => {
    const editor = openTestEditor('```\nx\n```\n\n    indented\n');
    const buttons = editor.view.dom.querySelectorAll(
      '.block-editor__code-copy'
    );
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute('aria-label')).toBe('Copy plain text code');
  });

  it('never changes the note', () => {
    const source = '```js\nlet a\n```\n';
    const editor = openTestEditor(source);
    expect(markdownOf(editor)).toBe(source);
  });
});

describe('keys inside the block (Live’s commands)', () => {
  it.each([
    ['python', 'def f():'],
    ['ts', 'function f() {'],
    ['ts', '  const a = 1;']
  ])('Enter indents a %s line exactly like Live', async (info, line) => {
    const editor = await openCode(info, line);
    caretIn(editor, line, line.length);
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe(await liveEnter(info, line));
  });

  it('Tab indents the line by two spaces, Shift+Tab and Backspace undo it', () => {
    const editor = openTestEditor('```\nx\n```\n');
    caretIn(editor, 'x', 1);
    press(editor, 'Tab');
    expect(markdownOf(editor)).toBe('```\n  x\n```\n');
    press(editor, 'Tab', { isShift: true });
    expect(markdownOf(editor)).toBe('```\nx\n```\n');
    caretIn(editor, 'x', 0);
    type(editor, '    ');
    backspace(editor);
    expect(markdownOf(editor)).toBe('```\n  x\n```\n');
  });

  it('Enter in Markdown kept as source continues the list', () => {
    const editor = openTestEditor('- [ ] a\n- b\n');
    caretIn(editor, 'b', 1);
    press(editor, 'Enter');
    type(editor, 'c');
    expect(markdownOf(editor)).toBe('- [ ] a\n- b\n- c\n');
  });
});
