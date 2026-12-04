// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  autocompletion,
  currentCompletions,
  startCompletion
} from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { Editor } from '@tiptap/core';
import { slashCompletionSource } from '../editor/formatting-commands';
import { SLASH_COMMANDS } from '../editor/slash-commands';
import { noteMessages } from '../messages';
import {
  caretAtEnd,
  destroyTestEditors,
  elementIn,
  markdownOf,
  openTestEditor,
  press,
  testRuntime,
  type
} from './block-editor-test-harness';
import { activeSlash, slashMenuOptions } from './extensions/slash-menu';
import { activeSuggestion } from './extensions/wikilink-suggestion';

/**
 * The `/` block menu of the block editor, checked against the Live editor:
 * the same list, ranking, keys and the same Markdown for every command.
 */

afterEach(destroyTestEditors);

const LABELS = noteMessages.formatting.slashCommands;
const PAGE_LABEL = noteMessages.pageLink.command;

/** Live's commands with `/page` right after `/database`. */
function blockCommandLabels(): string[] {
  const labels: string[] = SLASH_COMMANDS.map(id => LABELS[id]);
  labels.splice(labels.indexOf(LABELS.database) + 1, 0, PAGE_LABEL);
  return labels;
}

function menuLabels(editor: Editor): string[] {
  return [
    ...elementIn(editor, '.cm-tooltip-autocomplete').querySelectorAll(
      '.cm-completionLabel'
    )
  ].map(label => label.textContent ?? '');
}

/** Types `/query` on an empty last line, then picks `label` with the keyboard. */
function runCommand(editor: Editor, query: string, label: string): void {
  type(editor, `/${query}`);
  const options = slashMenuOptions(LABELS, query, true, undefined, PAGE_LABEL);
  const index = options.findIndex(option => option.label === label);
  expect(index).toBeGreaterThanOrEqual(0);
  for (let step = 0; step < index; step += 1) {
    press(editor, 'ArrowDown');
  }
  expect(press(editor, 'Enter')).toBe(true);
}

describe('where the menu opens', () => {
  it('opens on a line holding only /query (spaces before allowed)', () => {
    const editor = openTestEditor('intro\n\n');
    caretAtEnd(editor);
    type(editor, '/');
    expect(activeSlash(editor.state)?.query).toBe('');
    // Live's 16 commands, then the 4 column layouts.
    expect(menuLabels(editor)).toHaveLength(21);
    type(editor, 'ta');
    expect(activeSlash(editor.state)?.query).toBe('ta');
  });

  it('opens after leading spaces', () => {
    const editor = openTestEditor('');
    type(editor, '  /');
    expect(activeSlash(editor.state)).not.toBeNull();
  });

  it('never opens after text, before text, in code, lists or quotes', () => {
    for (const source of ['a ', '- ', '> ', '# ']) {
      const editor = openTestEditor('');
      type(editor, `${source}/`);
      expect(activeSlash(editor.state)).toBeNull();
    }
    const code = openTestEditor('```\nx\n```\n');
    caretAtEnd(code);
    type(code, '/');
    expect(activeSlash(code.state)).toBeNull();
  });

  it('a space closes the menu and keeps the text', () => {
    const editor = openTestEditor('');
    type(editor, '/tab ');
    expect(activeSlash(editor.state)).toBeNull();
    expect(markdownOf(editor)).toBe('/tab ');
  });
});

describe('list, ranking and keys', () => {
  it('lists the 16 commands in Live order with their shortcuts and /page, then the column layouts', () => {
    const editor = openTestEditor('');
    type(editor, '/');
    expect(menuLabels(editor)).toEqual([
      ...blockCommandLabels(),
      '2 columns',
      '3 columns',
      '4 columns',
      '5 columns'
    ]);
    const details = [
      ...elementIn(editor, '.cm-tooltip-autocomplete').querySelectorAll(
        '.cm-completionDetail'
      )
    ].map(detail => detail.textContent);
    expect(details.length).toBe(7);
  });

  it('highlights the matched letters', () => {
    const editor = openTestEditor('');
    type(editor, '/tab');
    const first = elementIn(editor, '.cm-tooltip-autocomplete li');
    expect(first.querySelector('.cm-completionMatchedText')?.textContent).toBe(
      'Tab'
    );
  });

  it('ranks queries exactly as the Live editor (CodeMirror autocompletion)', async () => {
    const formatting = noteMessages.formatting;
    const runtime = {
      formattingLabels: {
        tableHeader: formatting.tableHeader,
        calloutPlaceholder: '',
        linkUrlPlaceholder: formatting.linkUrlPlaceholder,
        slashCommands: LABELS
      },
      onRequestImage: () => undefined,
      onRequestDatabase: () => undefined,
      onRequestMeeting: () => undefined
    };
    for (const query of [
      '',
      't',
      'tab',
      'li',
      'h1',
      'co',
      'ta',
      'bl',
      'xyz',
      'ToC',
      'list'
    ]) {
      const doc = `/${query}`;
      const view = new EditorView({
        state: EditorState.create({
          doc,
          selection: { anchor: doc.length },
          extensions: [
            markdown({ base: markdownLanguage }),
            autocompletion({
              override: [slashCompletionSource(runtime, true)]
            })
          ]
        }),
        parent: document.body
      });
      startCompletion(view);
      await new Promise(resolve => setTimeout(resolve, 80));
      const live = currentCompletions(view.state).map(option => option.label);
      view.destroy();
      expect(
        slashMenuOptions(LABELS, query, true).map(option => option.label)
      ).toEqual(live);
    }
  });

  it('arrows wrap, Escape closes and leaves /query', () => {
    const editor = openTestEditor('');
    type(editor, '/head');
    expect(press(editor, 'ArrowUp')).toBe(true);
    expect(activeSlash(editor.state)?.selected).toBe(2);
    expect(press(editor, 'ArrowDown')).toBe(true);
    expect(activeSlash(editor.state)?.selected).toBe(0);
    expect(press(editor, 'Escape')).toBe(true);
    expect(activeSlash(editor.state)).toBeNull();
    expect(markdownOf(editor)).toBe('/head');
  });

  it('Ctrl+Space reopens it', () => {
    const editor = openTestEditor('');
    type(editor, '/h');
    press(editor, 'Escape');
    expect(press(editor, ' ', { isCtrl: true })).toBe(true);
    expect(activeSlash(editor.state)?.query).toBe('h');
  });

  it('a click on an option applies it', () => {
    const editor = openTestEditor('');
    type(editor, '/');
    const quote = [
      ...elementIn(editor, '.cm-tooltip-autocomplete').querySelectorAll('li')
    ].find(option => option.textContent?.startsWith('Quote'));
    quote?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    type(editor, 'a');
    expect(markdownOf(editor)).toBe('> a');
  });
});

describe('the Markdown each command writes', () => {
  it.each([
    ['h1', 'Heading 1', '# T'],
    ['h2', 'Heading 2', '## T'],
    ['h3', 'Heading 3', '### T'],
    ['bul', 'Bulleted list', '- T'],
    ['num', 'Numbered list', '1. T'],
    ['task', 'Task list', '- [ ] T'],
    ['quo', 'Quote', '> T'],
    ['code', 'Code block', '```\nT\n```']
  ])('/%s → %s', (query, label, expected) => {
    const editor = openTestEditor('');
    runCommand(editor, query, label);
    type(editor, 'T');
    expect(markdownOf(editor)).toBe(expected);
  });

  it('a numbered list continues the numbered list right above', () => {
    const editor = openTestEditor('1. a\n\n');
    caretAtEnd(editor);
    runCommand(editor, 'num', 'Numbered list');
    type(editor, 'b');
    expect(markdownOf(editor)).toBe('1. a\n2. b\n');
  });

  it('a table is Live’s 3-column table, first header cell selected', () => {
    const editor = openTestEditor('intro\n\n');
    caretAtEnd(editor);
    runCommand(editor, 'table', 'Table');
    expect(markdownOf(editor)).toBe(
      'intro\n\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|   |   |   |\n|   |   |   |\n'
    );
    const { from, to, $from } = editor.state.selection;
    expect($from.parent.type.name).toBe('tableHeader');
    expect(editor.state.doc.textBetween(from, to)).toBe('Column 1');
  });

  it('a divider and a table of contents put the caret after them', () => {
    const editor = openTestEditor('text\n\n');
    caretAtEnd(editor);
    runCommand(editor, 'div', 'Divider');
    type(editor, 'x');
    expect(markdownOf(editor)).toBe('text\n\n---\n\nx\n');
    const toc = openTestEditor('# A\n\n');
    caretAtEnd(toc);
    runCommand(toc, 'toc', 'Table of contents');
    expect(markdownOf(toc)).toMatch(/^# A\n\n\[TOC\]\n/);
  });

  it('a callout selects its placeholder so typing replaces it', () => {
    const editor = openTestEditor('');
    runCommand(editor, 'call', 'Callout');
    expect(markdownOf(editor)).toBe('> [!callout gray info]\n> Empty callout');
    type(editor, 'Note');
    expect(markdownOf(editor)).toBe('> [!callout gray info]\n> Note');
  });

  it('link to note inserts [[]] and opens the title list', () => {
    const editor = openTestEditor('');
    runCommand(editor, 'link', 'Link to note');
    expect(markdownOf(editor)).toBe('[[]]');
    expect(activeSuggestion(editor.state)?.query).toBe('');
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe('[[Plan]]');
  });

  it('/image empties the line and opens the file picker', () => {
    const onRequestImage = vi.fn();
    const editor = openTestEditor('a\n\n', {
      runtime: testRuntime({ onRequestImage })
    });
    caretAtEnd(editor);
    runCommand(editor, 'img', 'Image');
    expect(onRequestImage).toHaveBeenCalledOnce();
    expect(markdownOf(editor)).toBe('a\n\n');
  });

  it('/database empties the line and asks the app for a database', () => {
    const onRequestDatabase = vi.fn();
    const editor = openTestEditor('', {
      runtime: testRuntime({ onRequestDatabase })
    });
    runCommand(editor, 'data', 'Database');
    expect(onRequestDatabase).toHaveBeenCalledOnce();
    expect(markdownOf(editor)).toBe('');
  });

  it('/meeting empties the line and asks the app for a meeting', () => {
    const onRequestMeeting = vi.fn();
    const editor = openTestEditor('', {
      runtime: testRuntime({ onRequestMeeting })
    });
    runCommand(editor, 'meet', 'Meeting');
    expect(onRequestMeeting).toHaveBeenCalledOnce();
    expect(markdownOf(editor)).toBe('');
  });

  it('one undo restores the /query', () => {
    const editor = openTestEditor('');
    runCommand(editor, 'h1', 'Heading 1');
    expect(editor.state.doc.firstChild?.type.name).toBe('heading');
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe('/h1');
  });
});
