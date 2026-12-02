// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import {
  EMPTY_LINK_TITLE_INDEX,
  buildLinkTitleIndex
} from '../model/link-resolution';
import { noteMessages } from '../messages';
import {
  caretAtEnd,
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  press,
  testRuntime,
  type
} from './block-editor-test-harness';
import { BLOCK_NODES } from './extensions/block-schema';
import {
  confirmPageRemoval,
  removedPageIds
} from './extensions/page-link-node';
import type { PageRemoval } from './extensions/page-link-node';
import { slashMenuOptions } from './extensions/slash-menu';
import { setWikilinkIndex } from './extensions/wikilink-node';

/**
 * Page blocks (`<!-- page: <id> -->`, contract §13) in the block editor:
 * what they show, `/page`, and removals held back until the app confirms.
 */

afterEach(destroyTestEditors);

const PLAN = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
const BLANK = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const GONE = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';

const TITLES = buildLinkTitleIndex([
  { id: PLAN, title: 'Plan', createdAt: 1 },
  { id: BLANK, title: '', createdAt: 2 }
]);

const LABELS = noteMessages.pageLink;

function marker(id: string): string {
  return `<!-- page: ${id} -->`;
}

function pageElements(editor: Editor): HTMLElement[] {
  return [
    ...editor.view.dom.querySelectorAll<HTMLElement>('.block-editor__page')
  ];
}

function pageTexts(editor: Editor): string[] {
  return pageElements(editor).map(element => element.textContent ?? '');
}

/** Selects the `index`-th page block (as clicking or arrowing onto it does). */
function selectPage(editor: Editor, index: number): void {
  const positions: number[] = [];
  editor.state.doc.descendants((node, position) => {
    if (node.type.name === BLOCK_NODES.pageLink) {
      positions.push(position);
    }
  });
  const position = positions[index];
  if (position === undefined) {
    throw new Error(`No page block ${index}`);
  }
  editor.view.dispatch(
    editor.state.tr.setSelection(
      NodeSelection.create(editor.state.doc, position)
    )
  );
}

function openWithRemovals(markdown: string) {
  const removals: PageRemoval[] = [];
  const onPageBlocksRemoved = vi.fn((removal: PageRemoval) => {
    removals.push(removal);
  });
  const editor = openTestEditor(markdown, {
    runtime: testRuntime({ onPageBlocksRemoved }),
    linkIndex: TITLES
  });
  return { editor, removals, onPageBlocksRemoved };
}

describe('page blocks', () => {
  it('show the live title, "Untitled" and "Page not found", and write back as is', () => {
    const note = [
      'Intro',
      '',
      marker(PLAN),
      marker(BLANK),
      '',
      `<!--page:${GONE}-->  `,
      ''
    ].join('\n');
    const editor = openTestEditor(note, { linkIndex: TITLES });
    expect(pageTexts(editor)).toEqual([
      'Plan',
      LABELS.untitled,
      LABELS.notFound
    ]);
    const [plan, , gone] = pageElements(editor);
    expect(plan?.querySelector('button')?.getAttribute('aria-label')).toBe(
      LABELS.open('Plan')
    );
    expect(gone?.querySelector('button')).toBeNull();
    expect(
      gone?.querySelector('.block-editor__page-link--missing')
    ).not.toBeNull();
    expect(markdownOf(editor)).toBe(note);
  });

  it('follow a rename without touching the note', () => {
    const note = `${marker(PLAN)}\n`;
    const editor = openTestEditor(note, { linkIndex: TITLES });
    editor.view.dispatch(
      setWikilinkIndex(
        editor.state.tr,
        buildLinkTitleIndex([{ id: PLAN, title: 'Roadmap', createdAt: 1 }])
      )
    );
    expect(pageTexts(editor)).toEqual(['Roadmap']);
    expect(markdownOf(editor)).toBe(note);
  });

  it('assume the page exists while the titles load', () => {
    const editor = openTestEditor(marker(GONE), {
      linkIndex: EMPTY_LINK_TITLE_INDEX
    });
    expect(pageTexts(editor)).toEqual([LABELS.untitled]);
  });

  it('open their page on click', () => {
    const onOpenPage = vi.fn();
    const editor = openTestEditor(marker(PLAN), {
      runtime: testRuntime({ onOpenPage }),
      linkIndex: TITLES
    });
    pageElements(editor)[0]?.querySelector('button')?.click();
    expect(onOpenPage).toHaveBeenCalledWith(PLAN);
  });

  it('are not made from a marker line inside a paragraph or a fence', () => {
    const note = `Text\n\n\`\`\`\n${marker(PLAN)}\n\`\`\`\n\n ${marker(PLAN)}\n`;
    const editor = openTestEditor(note, { linkIndex: TITLES });
    expect(pageElements(editor)).toHaveLength(0);
    expect(markdownOf(editor)).toBe(note);
  });
});

describe('/page', () => {
  it('is listed after /database and asks the app for a page', () => {
    const onRequestPage = vi.fn();
    const editor = openTestEditor('a\n\n', {
      runtime: testRuntime({ onRequestPage })
    });
    caretAtEnd(editor);
    type(editor, '/page');
    const options = slashMenuOptions(
      noteMessages.formatting.slashCommands,
      'page',
      true,
      undefined,
      LABELS.command
    );
    const index = options.findIndex(option => option.label === LABELS.command);
    expect(index).toBeGreaterThanOrEqual(0);
    for (let step = 0; step < index; step += 1) {
      press(editor, 'ArrowDown');
    }
    expect(press(editor, 'Enter')).toBe(true);
    expect(onRequestPage).toHaveBeenCalledOnce();
    expect(markdownOf(editor)).toBe('a\n\n');
  });

  it('is not offered without its label', () => {
    const labels = slashMenuOptions(
      noteMessages.formatting.slashCommands,
      '',
      true
    ).map(option => option.label);
    expect(labels).not.toContain(LABELS.command);
  });
});

describe('removing a page block', () => {
  it('is held back until the app confirms, then applies outside the undo history', () => {
    const note = `Intro\n\n${marker(PLAN)}\n\nOutro`;
    const { editor, removals } = openWithRemovals(note);
    selectPage(editor, 0);
    press(editor, 'Backspace');
    if (removals.length === 0) {
      editor.view.dispatch(editor.state.tr.deleteSelection());
    }

    expect(removals).toHaveLength(1);
    expect(removals[0]?.noteIds).toEqual([PLAN]);
    expect(markdownOf(editor)).toBe(note);

    const removal = removals[0];
    if (!removal) {
      throw new Error('No removal');
    }
    expect(editor.state.doc.eq(removal.transaction.before)).toBe(true);
    editor.view.dispatch(confirmPageRemoval(removal.transaction));
    expect(markdownOf(editor)).not.toContain('page:');
    expect(pageElements(editor)).toHaveLength(0);

    press(editor, 'z', { isMod: true });
    expect(markdownOf(editor)).not.toContain('page:');
  });

  it('holds back a text selection deleted across a page block', () => {
    const { editor, removals } = openWithRemovals(
      `Intro\n\n${marker(PLAN)}\n\nOutro`
    );
    const { doc } = editor.state;
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(doc, 1, doc.content.size - 1)
      )
    );
    editor.view.dispatch(editor.state.tr.deleteSelection());
    expect(removals.map(removal => removal.noteIds)).toEqual([[PLAN]]);
    expect(pageElements(editor)).toHaveLength(1);
  });

  it('cancelled: the block stays where it was', () => {
    const note = `${marker(PLAN)}\n\nText`;
    const { editor, removals } = openWithRemovals(note);
    selectPage(editor, 0);
    editor.view.dispatch(editor.state.tr.deleteSelection());
    expect(removals).toHaveLength(1);
    // The app never applies it: nothing else to do.
    expect(markdownOf(editor)).toBe(note);
    expect(pageTexts(editor)).toEqual(['Plan']);
  });

  it('passes for an external reload, an unknown page or a second block of the same page', () => {
    const { editor, onPageBlocksRemoved } = openWithRemovals(
      `${marker(PLAN)}\n\n${marker(PLAN)}\n\n${marker(GONE)}\n\nText`
    );
    // One of two blocks of the same page.
    selectPage(editor, 1);
    editor.view.dispatch(editor.state.tr.deleteSelection());
    // A page the titles do not know (deleted elsewhere).
    selectPage(editor, 1);
    editor.view.dispatch(editor.state.tr.deleteSelection());
    expect(pageElements(editor)).toHaveLength(1);
    // An external reload replaces the document.
    editor.view.dispatch(
      editor.state.tr
        .delete(0, editor.state.doc.content.size)
        .setMeta('preventUpdate', true)
    );
    expect(pageElements(editor)).toHaveLength(0);
    expect(onPageBlocksRemoved).not.toHaveBeenCalled();
  });

  it('removedPageIds: pages whose last block goes, known pages only', () => {
    const before = openTestEditor(
      `${marker(PLAN)}\n\n${marker(BLANK)}\n\n${marker(GONE)}`
    ).state.doc;
    const after = openTestEditor('Text').state.doc;
    expect(removedPageIds(before, after, TITLES)).toEqual([PLAN, BLANK]);
    expect(removedPageIds(before, after, EMPTY_LINK_TITLE_INDEX)).toEqual([
      PLAN,
      BLANK,
      GONE
    ]);
    expect(removedPageIds(before, before, TITLES)).toEqual([]);
  });
});
