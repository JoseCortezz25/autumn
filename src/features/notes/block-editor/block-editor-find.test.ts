// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { FIND_DIRECTIONS } from '../editor/find-navigation';
import {
  caretAtStart,
  caretIn,
  destroyTestEditors,
  elementIn,
  markdownOf,
  openTestEditor,
  selectText,
  testRuntime,
  type
} from './block-editor-test-harness';
import {
  closeFindInBlocks,
  findSummaryOf,
  openFindInBlocks,
  setFindQuery,
  stepFind
} from './extensions/find-in-note';

/**
 * Find in note (`⌘F`) in the block editor: Live's matching (literal, case-
 * and accent-insensitive), count, navigation with wrap, the active match
 * kept across edits, and matches inside chips, tables and link URLs.
 */

afterEach(destroyTestEditors);

function search(editor: Editor, query: string): void {
  openFindInBlocks(editor.view);
  setFindQuery(editor.view, query);
}

function selectedText(editor: Editor): string {
  const { from, to } = editor.state.selection;
  return editor.state.doc.textBetween(from, to);
}

function countOf(editor: Editor) {
  const summary = findSummaryOf(editor.state);
  return summary
    ? { count: summary.matchCount, active: summary.activeIndex }
    : null;
}

describe('matching and count (P-FIND-03/05)', () => {
  it('is literal, case- and accent-insensitive', () => {
    const editor = openTestEditor('Nació la NACIÓN\n\naxb\n');
    search(editor, 'nacio');
    expect(countOf(editor)).toEqual({ count: 2, active: 0 });
    setFindQuery(editor.view, 'a.b');
    expect(countOf(editor)).toEqual({ count: 0, active: null });
    setFindQuery(editor.view, '');
    expect(countOf(editor)).toEqual({ count: 0, active: null });
  });

  it('tints every match and rings the active one', () => {
    const editor = openTestEditor('one two one `one` ==one==\n');
    caretAtStart(editor);
    search(editor, 'one');
    const marks = editor.view.dom.querySelectorAll('.cm-find-match');
    expect(marks).toHaveLength(4);
    expect(
      editor.view.dom.querySelectorAll('.cm-find-match-active')
    ).toHaveLength(1);
  });

  it('reports the summary to the runtime and closes with null', () => {
    const onFindChange = vi.fn();
    const editor = openTestEditor('a b a\n', {
      runtime: testRuntime({ onFindChange })
    });
    search(editor, 'a');
    expect(onFindChange).toHaveBeenLastCalledWith({
      query: 'a',
      matchCount: 2,
      activeIndex: 0
    });
    closeFindInBlocks(editor.view);
    expect(onFindChange).toHaveBeenLastCalledWith(null);
  });
});

describe('navigation (P-FIND-02/06/07/08/11)', () => {
  it('starts at the first match after the caret and selects it', () => {
    const editor = openTestEditor('cat one\n\ncat two\n\ncat three\n');
    caretIn(editor, 'two', 0);
    search(editor, 'cat');
    expect(countOf(editor)?.active).toBe(2);
    expect(selectedText(editor)).toBe('cat');
  });

  it('next / previous wrap at both ends', () => {
    const editor = openTestEditor('x a x b x\n');
    caretAtStart(editor);
    search(editor, 'x');
    stepFind(editor.view, FIND_DIRECTIONS.next);
    stepFind(editor.view, FIND_DIRECTIONS.next);
    expect(countOf(editor)?.active).toBe(2);
    stepFind(editor.view, FIND_DIRECTIONS.next);
    expect(countOf(editor)?.active).toBe(0);
    stepFind(editor.view, FIND_DIRECTIONS.previous);
    expect(countOf(editor)?.active).toBe(2);
  });

  it('prefills a selection inside one block and keeps the last query', () => {
    const editor = openTestEditor('alpha beta alpha\n');
    selectText(editor, 'beta');
    openFindInBlocks(editor.view);
    expect(findSummaryOf(editor.state)?.query).toBe('beta');
    closeFindInBlocks(editor.view);
    caretAtStart(editor);
    openFindInBlocks(editor.view);
    expect(findSummaryOf(editor.state)?.query).toBe('beta');
  });

  it('closing leaves the active match selected', () => {
    const editor = openTestEditor('a find me b\n');
    search(editor, 'find');
    caretAtStart(editor);
    closeFindInBlocks(editor.view);
    expect(selectedText(editor)).toBe('find');
    expect(findSummaryOf(editor.state)).toBeNull();
  });

  it('an edit keeps the active match while it still matches', () => {
    const editor = openTestEditor('w\n\nw w\n');
    caretAtStart(editor);
    search(editor, 'w');
    stepFind(editor.view, FIND_DIRECTIONS.next);
    expect(countOf(editor)).toEqual({ count: 3, active: 1 });
    caretAtStart(editor);
    type(editor, 'w');
    // One more match above it: the same match stays active ("3 of 4").
    expect(countOf(editor)).toEqual({ count: 4, active: 2 });
    expect(markdownOf(editor)).toBe('ww\n\nw w\n');
  });
});

describe('matches inside rendered nodes (P-FIND-12, P-TBL-03)', () => {
  it('finds text in a table cell, tints it in the cell and selects it', () => {
    const editor = openTestEditor(
      '| Name | Note |\n| --- | --- |\n| apple | **pie** pie |\n'
    );
    search(editor, 'pie');
    expect(countOf(editor)).toEqual({ count: 2, active: 0 });
    expect(selectedText(editor)).toBe('pie');
    expect(editor.state.selection.$from.parent.type.name).toBe('tableCell');
    expect(elementIn(editor, 'td .cm-find-match-active').textContent).toBe(
      'pie'
    );
    expect(editor.view.dom.querySelectorAll('td .cm-find-match')).toHaveLength(
      2
    );
    stepFind(editor.view, FIND_DIRECTIONS.next);
    expect(countOf(editor)).toEqual({ count: 2, active: 1 });
    closeFindInBlocks(editor.view);
    expect(editor.view.dom.querySelector('td .cm-find-match')).toBeNull();
    expect(markdownOf(editor)).toBe(
      '| Name | Note |\n| --- | --- |\n| apple | **pie** pie |\n'
    );
  });

  it('never finds a match across two cells', () => {
    const editor = openTestEditor('| ab | cd |\n| --- | --- |\n');
    search(editor, 'bc');
    expect(countOf(editor)?.count).toBe(0);
  });

  it('finds a chip by its target or alias and tints it', () => {
    const editor = openTestEditor('see [[Plan|the plan]]\n');
    search(editor, 'plan');
    expect(countOf(editor)?.count).toBe(2);
    expect(
      elementIn(editor, '.cm-wikilink-chip').classList.contains('cm-find-match')
    ).toBe(true);
  });

  it('finds a link URL and reveals it after the link while active', () => {
    const editor = openTestEditor('a [site](https://example.com) b\n');
    search(editor, 'example');
    expect(countOf(editor)?.count).toBe(1);
    expect(selectedText(editor)).toBe('site');
    const reveal = elementIn(editor, '.block-editor__find-reveal');
    expect(reveal.textContent).toBe('(https://example.com)');
    expect(reveal.querySelector('.cm-find-match-active')?.textContent).toBe(
      'example'
    );
  });

  it('finds an image by its alt text', () => {
    const editor = openTestEditor(
      '![a red fox|200](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)\n'
    );
    search(editor, 'fox');
    expect(countOf(editor)?.count).toBe(1);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
  });

  it('searches code blocks and Markdown kept as source as text', () => {
    const editor = openTestEditor('```\nneedle\n```\n\n- [ ] a\n- needle\n');
    search(editor, 'needle');
    expect(countOf(editor)?.count).toBe(2);
  });
});
