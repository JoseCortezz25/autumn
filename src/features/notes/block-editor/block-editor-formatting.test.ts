// @vitest-environment happy-dom
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import { sliceMarkdown } from './block-editor-commands';
import {
  activeBlockFormats,
  removeHighlightFormat,
  removeTextColorFormat,
  toggleHighlightFormat,
  toggleTextColorFormat
} from './block-formatting';
import {
  backspace,
  caretAtEnd,
  caretIn,
  destroyTestEditors,
  elementIn,
  markdownOf,
  openTestEditor,
  press,
  selectText,
  type
} from './block-editor-test-harness';
import { commitLinkEdit, linkFieldStateOf } from './extensions/link-field';
import { DEFAULT_HIGHLIGHT_COLOR } from '../editor/highlight-syntax';
import { setLastHighlightColor } from '../editor/last-highlight-color';
import { getLastTextColor } from '../editor/last-text-color';

/**
 * Formatting in the block editor with the Live editor's semantics
 * (`formatting-transforms.ts`), checked on the saved Markdown: shortcuts,
 * caret-in-word behaviour, highlights, `⌘K`, heading / list / quote
 * conversions, source blocks, the toolbar's active formats, tasks, Tab
 * and paste.
 */

afterEach(() => {
  destroyTestEditors();
  setLastHighlightColor(DEFAULT_HIGHLIGHT_COLOR);
});

describe('text colors', () => {
  it('colors only the selected range and keeps the rest byte for byte', () => {
    const editor = openTestEditor('*a*  budget line ++u++\n');
    selectText(editor, 'budget line');
    toggleTextColorFormat(editor, 'red');
    expect(markdownOf(editor)).toBe('*a*  =={red:text}budget line== ++u++\n');
    expect(activeBlockFormats(editor.state).textColor).toBe('red');
    expect(activeBlockFormats(editor.state).highlight).toBeNull();
    expect(getLastTextColor()).toBe('red');
  });

  it('recolors, toggles off with the same color, and Remove clears', () => {
    const editor = openTestEditor('a b\n');
    selectText(editor, 'a');
    toggleTextColorFormat(editor, 'green');
    toggleTextColorFormat(editor, 'blue');
    expect(markdownOf(editor)).toBe('=={blue:text}a== b\n');
    toggleTextColorFormat(editor, 'blue');
    expect(markdownOf(editor)).toBe('a b\n');
    selectText(editor, 'b');
    toggleTextColorFormat(editor, 'teal');
    removeTextColorFormat(editor);
    expect(markdownOf(editor)).toBe('a b\n');
  });

  it('replaces a highlight, and a highlight replaces it', () => {
    const editor = openTestEditor('=={green}word== x\n');
    selectText(editor, 'word');
    toggleTextColorFormat(editor, 'red');
    expect(markdownOf(editor)).toBe('=={red:text}word== x\n');
    toggleHighlightFormat(editor, 'yellow');
    expect(markdownOf(editor)).toBe('==word== x\n');
  });

  it('Remove highlight leaves a text color alone', () => {
    const editor = openTestEditor('=={red:text}word==\n');
    selectText(editor, 'word');
    expect(removeHighlightFormat(editor)).toBe(false);
    expect(markdownOf(editor)).toBe('=={red:text}word==\n');
  });

  it('typing inside colored text keeps the color, one undo step', () => {
    const editor = openTestEditor('=={red:text}word==\n');
    caretIn(editor, 'word', 2);
    type(editor, 'x');
    expect(markdownOf(editor)).toBe('=={red:text}woxrd==\n');
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe('=={red:text}word==\n');
  });

  it('deleting inside colored text keeps the color, one undo step', () => {
    const editor = openTestEditor('=={red:text}word==\n');
    caretIn(editor, 'word', 2);
    backspace(editor);
    expect(markdownOf(editor)).toBe('=={red:text}wrd==\n');
    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).toBe('=={red:text}word==\n');
  });

  it('keeps an unknown text color as written', () => {
    const editor = openTestEditor('=={magenta:text}x== y\n');
    expect(markdownOf(editor)).toBe('=={magenta:text}x== y\n');
  });
});

describe('inline formats at a caret (P-FMT-01/02/06)', () => {
  it('⌘B with the caret inside a word wraps the word, caret kept', () => {
    const editor = openTestEditor('hello world\n');
    caretIn(editor, 'world', 2);
    press(editor, 'b', { isMod: true });
    expect(markdownOf(editor)).toBe('hello **world**\n');
    expect(editor.state.selection.from).toBe(1 + 'hello wo'.length);
  });

  it('⌘B on bold text unwraps the whole bold span', () => {
    const editor = openTestEditor('a **bold** b\n');
    caretIn(editor, 'bold', 2);
    press(editor, 'b', { isMod: true });
    expect(markdownOf(editor)).toBe('a bold b\n');
  });

  it('⌘B outside words formats what is typed next', () => {
    const editor = openTestEditor('a \n');
    caretIn(editor, 'a ', 2);
    press(editor, 'b', { isMod: true });
    type(editor, 'x');
    expect(markdownOf(editor)).toBe('a **x**\n');
  });

  it('⌘I writes *text*, unwraps _text_, and makes ***b*** on bold', () => {
    const editor = openTestEditor('it _un_ **b**\n');
    selectText(editor, 'it');
    press(editor, 'i', { isMod: true });
    selectText(editor, 'un');
    press(editor, 'i', { isMod: true });
    selectText(editor, 'b');
    press(editor, 'i', { isMod: true });
    expect(markdownOf(editor)).toBe('*it* un ***b***\n');
  });

  it('a selection spanning blocks formats each block, trimmed', () => {
    const editor = openTestEditor('- one \n- two\n');
    const { doc } = editor.state;
    editor.commands.setTextSelection({ from: 1, to: doc.content.size - 1 });
    press(editor, 'b', { isMod: true });
    expect(markdownOf(editor)).toBe('- **one** \n- **two**\n');
  });

  it('every formatting chord is handled (WebKit never formats)', () => {
    const editor = openTestEditor('x\n');
    caretAtEnd(editor);
    for (const key of ['b', 'i', 'u', 'k']) {
      expect(press(editor, key, { isMod: true })).toBe(true);
    }
  });
});

describe('highlights (P-FMT-06, P-TB-17..19)', () => {
  it('⌘⇧H highlights in yellow by default and removes a highlight', () => {
    const editor = openTestEditor('hi =={green}g==\n');
    selectText(editor, 'hi');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('==hi== =={green}g==\n');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('hi =={green}g==\n');
    selectText(editor, 'g');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('hi g\n');
  });

  it('⌘⇧H removes a colored highlight instead of turning it yellow', () => {
    const editor = openTestEditor('a =={blue}word== b\n');
    selectText(editor, 'word');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('a word b\n');
    const caret = openTestEditor('a =={blue}word== b\n');
    caretIn(caret, 'word', 2);
    press(caret, 'h', { isMod: true, isShift: true });
    expect(markdownOf(caret)).toBe('a word b\n');
  });

  it('⌘⇧H applies the color last picked in the toolbar', () => {
    const editor = openTestEditor('a b c\n');
    selectText(editor, 'a');
    toggleHighlightFormat(editor, 'green');
    removeHighlightFormat(editor);
    selectText(editor, 'b');
    press(editor, 'h', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('a =={green}b== c\n');
  });

  it('swatches set a color, the same color removes it, Remove clears', () => {
    const editor = openTestEditor('a b\n');
    selectText(editor, 'a');
    toggleHighlightFormat(editor, 'green');
    expect(markdownOf(editor)).toBe('=={green}a== b\n');
    toggleHighlightFormat(editor, 'blue');
    expect(markdownOf(editor)).toBe('=={blue}a== b\n');
    expect(activeBlockFormats(editor.state).highlight).toBe('blue');
    toggleHighlightFormat(editor, 'blue');
    expect(markdownOf(editor)).toBe('a b\n');
    selectText(editor, 'b');
    toggleHighlightFormat(editor, 'teal');
    removeHighlightFormat(editor);
    expect(markdownOf(editor)).toBe('a b\n');
  });
});

describe('headings, lists and quotes (P-FMT-08..14, P-LST-10)', () => {
  it('⌘⌥1 replaces a list marker, keeps a quote, toggles off', () => {
    const list = openTestEditor('- item\n');
    caretAtEnd(list);
    press(list, '1', { isMod: true, isAlt: true });
    expect(markdownOf(list)).toBe('# item\n');
    press(list, '1', { isMod: true, isAlt: true });
    expect(markdownOf(list)).toBe('item\n');
    const quote = openTestEditor('> q\n');
    caretAtEnd(quote);
    press(quote, '1', { isMod: true, isAlt: true });
    expect(markdownOf(quote)).toBe('> # q\n');
  });

  it('a heading becomes a list item; bullet ⇄ task keeps the bullet', () => {
    const editor = openTestEditor('# Title\n');
    caretAtEnd(editor);
    press(editor, '8', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('- Title\n');
    const plus = openTestEditor('+ a\n+ b\n');
    caretAtEnd(plus);
    press(plus, '9', { isMod: true, isShift: true });
    expect(markdownOf(plus)).toBe('+ [ ] a\n+ [ ] b\n');
    press(plus, '8', { isMod: true, isShift: true });
    expect(markdownOf(plus)).toBe('+ a\n+ b\n');
  });

  it('⌘⇧9 on a task list removes the task markers', () => {
    const editor = openTestEditor('- [x] done\n');
    caretAtEnd(editor);
    press(editor, '9', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('done\n');
  });

  it('⌘⇧. quotes and unquotes; a list is quoted whole', () => {
    const editor = openTestEditor('a\n');
    caretAtEnd(editor);
    press(editor, '.', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('> a\n');
    press(editor, '.', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('a\n');
    const list = openTestEditor('- a\n- b\n');
    caretAtEnd(list);
    press(list, '.', { isMod: true, isShift: true });
    expect(markdownOf(list)).toBe('> - a\n> - b\n');
  });
});

describe('source text: code and Markdown kept as source', () => {
  it('⌘B in a code block writes the markers, as Live does', () => {
    const editor = openTestEditor('```\nlet x\n```\n');
    selectText(editor, 'x');
    press(editor, 'b', { isMod: true });
    expect(markdownOf(editor)).toBe('```\nlet **x**\n```\n');
  });

  it('formats Markdown kept as source with Live’s transforms', () => {
    const source = '1. [ ] a\n2. b\n';
    const editor = openTestEditor(source);
    expect(editor.state.doc.firstChild?.type.name).toBe('markdownSource');
    caretIn(editor, 'a', 1);
    press(editor, 'Enter', { isMod: true });
    expect(markdownOf(editor)).toBe('1. [x] a\n2. b\n');
    selectText(editor, 'b');
    press(editor, 'b', { isMod: true });
    expect(markdownOf(editor)).toBe('1. [x] a\n2. **b**\n');
  });
});

describe('⌘K links (P-FMT-07, P-TB-14)', () => {
  it('links the selection to the URL placeholder and opens the field', () => {
    const editor = openTestEditor('a site b\n');
    selectText(editor, 'site');
    press(editor, 'k', { isMod: true });
    expect(markdownOf(editor)).toBe('a [site](url) b\n');
    expect(linkFieldStateOf(editor.state).href).toBe('url');
    commitLinkEdit(editor.view, 'https://a.b');
    expect(markdownOf(editor)).toBe('a [site](https://a.b) b\n');
    expect(linkFieldStateOf(editor.state).range).toBeNull();
  });

  it('a caret in a word links the word; inside a link edits its URL', () => {
    const editor = openTestEditor('see [docs](https://x.y) now\n');
    caretIn(editor, 'now', 1);
    press(editor, 'k', { isMod: true });
    expect(markdownOf(editor)).toBe('see [docs](https://x.y) [now](url)\n');
    commitLinkEdit(editor.view, '');
    expect(markdownOf(editor)).toBe('see [docs](https://x.y) now\n');
    caretIn(editor, 'docs', 2);
    press(editor, 'k', { isMod: true });
    expect(linkFieldStateOf(editor.state).href).toBe('https://x.y');
    commitLinkEdit(editor.view, 'https://z.w');
    expect(markdownOf(editor)).toBe('see [docs](https://z.w) now\n');
  });

  it('a selected URL links to itself; outside words the URL is inserted', () => {
    // A URL typed in the editor is text (a loaded bare URL is a link chip).
    const editor = openTestEditor('go \n');
    caretAtEnd(editor);
    type(editor, 'https://a.b ');
    selectText(editor, 'https://a.b');
    press(editor, 'k', { isMod: true });
    expect(markdownOf(editor)).toBe('go [https://a.b](https://a.b) \n');
    caretAtEnd(editor);
    press(editor, 'k', { isMod: true });
    commitLinkEdit(editor.view, 'https://c.d');
    expect(markdownOf(editor)).toBe(
      'go [https://a.b](https://a.b) [https://c.d](https://c.d)\n'
    );
  });

  it('in Markdown kept as source, ⌘K writes [text](url) like Live', () => {
    const editor = openTestEditor('1. [ ] a\n2. site\n');
    selectText(editor, 'site');
    press(editor, 'k', { isMod: true });
    expect(markdownOf(editor)).toBe('1. [ ] a\n2. [site](url)\n');
  });
});

describe('active formats (P-TB-08)', () => {
  it('mirrors marks, heading level, quote and list kind', () => {
    const editor = openTestEditor(
      '## **bold** [lnk](u)\n\n> - [ ] t\n\n=={red}x==\n'
    );
    selectText(editor, 'bold');
    expect(activeBlockFormats(editor.state)).toMatchObject({
      bold: true,
      heading: 2,
      link: false
    });
    selectText(editor, 'lnk');
    expect(activeBlockFormats(editor.state).link).toBe(true);
    selectText(editor, 't');
    expect(activeBlockFormats(editor.state)).toMatchObject({
      quote: true,
      task: true,
      bullet: false
    });
    selectText(editor, 'x');
    expect(activeBlockFormats(editor.state).highlight).toBe('red');
  });
});

describe('lists, tasks and keys (P-LST-02/05/08, P-EDIT-07)', () => {
  it('ordered markers show the written number and share the widest width', () => {
    const items = Array.from({ length: 10 }, (_, at) => `${at + 1}) x`);
    const editor = openTestEditor(`${items.join('\n')}\n`);
    const list = elementIn<HTMLElement>(editor, 'ol');
    expect(list.className).toContain('block-editor__ol--w4');
    const markers = [...list.querySelectorAll(':scope > li')].map(item =>
      item.getAttribute('data-marker')
    );
    expect(markers[0]).toBe('1)');
    expect(markers[9]).toBe('10)');
  });

  it('task checkboxes are not Tab stops and keep their label', () => {
    const editor = openTestEditor('- [ ] a\n');
    const checkbox = elementIn<HTMLInputElement>(editor, 'input');
    expect(checkbox.getAttribute('tabindex')).toBe('-1');
  });

  it('⌘Enter toggles the task; Tab never leaves the note', () => {
    const editor = openTestEditor('- [ ] a\n\nplain\n');
    caretIn(editor, 'a', 1);
    press(editor, 'Enter', { isMod: true });
    expect(markdownOf(editor)).toBe('- [x] a\n\nplain\n');
    caretAtEnd(editor);
    expect(press(editor, 'Tab')).toBe(true);
    expect(press(editor, 'Tab', { isShift: true })).toBe(true);
    expect(markdownOf(editor)).toBe('- [x] a\n\nplain\n');
  });

  it('⌘] / ⌘[ nest and un-nest a list item', () => {
    const editor = openTestEditor('- a\n- b\n');
    caretAtEnd(editor);
    press(editor, ']', { isMod: true });
    expect(markdownOf(editor)).toBe('- a\n  - b\n');
    press(editor, '[', { isMod: true });
    expect(markdownOf(editor)).toBe('- a\n- b\n');
  });

  it('toggles a task in a tight mixed list while keeping the tight separator', () => {
    const editor = openTestEditor('- [ ] a\n- b\n');
    const types: string[] = [];
    editor.state.doc.forEach(node => {
      types.push(node.type.name);
    });
    expect(types).toEqual(['taskList', 'bulletList']);
    caretIn(editor, 'a', 1);
    press(editor, 'Enter', { isMod: true });
    expect(markdownOf(editor)).toBe('- [x] a\n- b\n');
  });

  it('loads spaced task and bullet lists natively with zero fallbacks', () => {
    const source = [
      '- [ ] Clarify review item **=={red}IN REVIEW==**',
      '- [ ] Track follow-up **==IN PROGRESS==**',
      '  - [ ] Nested case',
      '',
      '',
      '',
      '- Summary item',
      '',
      '',
      ''
    ].join('\n');
    const editor = openTestEditor(source);
    const types: string[] = [];
    editor.state.doc.forEach(node => {
      types.push(node.type.name);
    });
    expect(types).toEqual([
      'taskList',
      'paragraph',
      'paragraph',
      'bulletList',
      'paragraph',
      'paragraph'
    ]);
    expect(types).not.toContain('markdownSource');
    expect(markdownOf(editor)).toBe(source);
  });
});

describe('paste (P-EDIT-08/09)', () => {
  function paste(
    editor: ReturnType<typeof openTestEditor>,
    data: Record<string, string>
  ): void {
    const transfer = new DataTransfer();
    for (const [format, value] of Object.entries(data)) {
      transfer.setData(format, value);
    }
    const event = new ClipboardEvent('paste', {
      clipboardData: transfer,
      bubbles: true,
      cancelable: true
    });
    editor.view.dom.dispatchEvent(event);
  }

  it('a URL pasted over a selection links it (www. gets https://)', () => {
    const editor = openTestEditor('my site\n');
    selectText(editor, 'site');
    paste(editor, { 'text/plain': 'www.example.com' });
    expect(markdownOf(editor)).toBe('my [site](https://www.example.com)\n');
  });

  it('part of a styled nested list item copies and pastes with its styles', () => {
    const source = openTestEditor(
      '- one\n  - *++Comment++*: **==THINK IT THROUGH==**\n'
    );
    let from = 0;
    let to = 0;
    source.state.doc.descendants((node, position) => {
      if (node.text === 'Comment') {
        from = position + 3;
      }
      if (node.text === 'THINK IT THROUGH') {
        to = position + 'THINK'.length;
      }
    });
    source.view.dispatch(
      source.state.tr.setSelection(
        TextSelection.create(source.state.doc, from, to)
      )
    );
    const copied = sliceMarkdown(source.state.selection.content());
    expect(copied).toBe('*++ment++*: **==THINK==**');

    const target = openTestEditor('a \n');
    caretAtEnd(target);
    paste(target, { 'text/plain': copied });
    expect(markdownOf(target)).toBe('a *++ment++*: **==THINK==**\n');
  });

  it('rich text pastes its plain text, read as Markdown', () => {
    const editor = openTestEditor('a\n');
    caretAtEnd(editor);
    paste(editor, {
      'text/plain': 'b',
      'text/html': '<b>b</b>'
    });
    expect(markdownOf(editor)).toBe('ab\n');
  });
});

describe('line commands (P-EDIT-11/12/13)', () => {
  it('⌥↑ / ⌥↓ move a block, each keeping its Markdown as written', () => {
    const editor = openTestEditor('* one\n\n__two__\n\nthree\n');
    caretIn(editor, 'two', 1);
    press(editor, 'ArrowUp', { isAlt: true });
    expect(markdownOf(editor)).toBe('__two__\n\n* one\n\nthree\n');
    press(editor, 'ArrowDown', { isAlt: true });
    press(editor, 'ArrowDown', { isAlt: true });
    expect(markdownOf(editor)).toBe('* one\n\nthree\n\n__two__\n');
  });

  it('moves a list item inside its list', () => {
    const editor = openTestEditor('- a\n- b\n- c\n');
    caretIn(editor, 'c', 1);
    press(editor, 'ArrowUp', { isAlt: true });
    expect(markdownOf(editor)).toBe('- a\n- c\n- b\n');
  });

  it('⇧⌥↓ duplicates the block, ⌘⇧K deletes it', () => {
    const editor = openTestEditor('a\n\nb\n');
    caretIn(editor, 'a', 1);
    press(editor, 'ArrowDown', { isAlt: true, isShift: true });
    expect(markdownOf(editor)).toBe('a\n\na\n\nb\n');
    press(editor, 'k', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('a\n\nb\n');
  });

  it('inside code, lines move and are deleted like Live', () => {
    const editor = openTestEditor('```\none\ntwo\n```\n');
    caretIn(editor, 'two', 1);
    press(editor, 'ArrowUp', { isAlt: true });
    expect(markdownOf(editor)).toBe('```\ntwo\none\n```\n');
    press(editor, 'k', { isMod: true, isShift: true });
    expect(markdownOf(editor)).toBe('```\none\n```\n');
  });
});
