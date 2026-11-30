// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type { CalloutHeaderHostOptions } from '../editor/live-preview-widgets';
import { buildLinkTitleIndex } from '../model/link-resolution';
import type { LinkTitleIndex } from '../model/link-resolution';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { HEADLESS_BLOCK_EDITOR_RUNTIME } from './extensions/block-editor-runtime';
import type { BlockEditorRuntime } from './extensions/block-editor-runtime';
import { currentMarkdown } from './extensions/markdown-sync';
import { activeSuggestion } from './extensions/wikilink-suggestion';
import { BLOCK_ORIGINS, loadBlockDocument } from './markdown/block-document';
import { markdownFixtures } from './markdown/markdown-fixtures';

/**
 * The rendered nodes of the block editor (wiki-links and `[[`
 * autocomplete, images, tables, callouts, the table of contents, embedded
 * databases) driven through ProseMirror's own handlers and their DOM, each
 * checked on the Markdown the note is saved with.
 */

const schema = getSchema(createBlockEditorExtensions());
const editors: Editor[] = [];

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
});

const TITLES = buildLinkTitleIndex([
  { id: 'n1', title: 'Plan', createdAt: 1 },
  { id: 'n2', title: 'Planning', createdAt: 2 },
  { id: 'n3', title: 'Big plan', createdAt: 3 }
]);

const IMAGE_ID = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';

/** A runtime with images resolved and every callback recorded. */
function testRuntime(
  overrides: Partial<BlockEditorRuntime> = {}
): BlockEditorRuntime {
  return {
    ...HEADLESS_BLOCK_EDITOR_RUNTIME,
    resolveImageSource: src =>
      src.startsWith('notacion-image://') ? `blob:${src.slice(17)}` : null,
    onOpenImage: vi.fn(),
    onOpenWikilink: vi.fn(),
    mountDatabaseBlock: vi.fn(() => () => undefined),
    ...overrides
  };
}

function openEditor(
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
      linkIndex: options.linkIndex ?? TITLES
    }),
    content: { type: 'doc', content: loaded.content }
  });
  editors.push(editor);
  return editor;
}

function markdownOf(editor: Editor): string | null {
  return currentMarkdown(editor.state);
}

function press(editor: Editor, key: string): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true
  });
  const { view } = editor;
  return Boolean(
    view.someProp('handleKeyDown', handler => handler(view, event))
  );
}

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

function caretAfter(editor: Editor, text: string): void {
  let position = -1;
  editor.state.doc.descendants((node, at) => {
    if (position === -1 && node.isText && node.text?.includes(text)) {
      position = at + (node.text?.indexOf(text) ?? 0) + text.length;
    }
  });
  if (position === -1) {
    throw new Error(`No text "${text}"`);
  }
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, position)
    )
  );
}

function element<T extends Element>(editor: Editor, selector: string): T {
  const found = editor.view.dom.querySelector<T>(selector);
  if (!found) {
    throw new Error(`No ${selector}`);
  }
  return found;
}

describe('Phase 3 constructs load natively', () => {
  it('holds every block of the rendered-blocks fixture as a native node', () => {
    const fixture = markdownFixtures().find(
      ([name]) => name === 'rendered-blocks.md'
    );
    const loaded = loadBlockDocument(fixture?.[1] ?? '', schema);
    expect(loaded.origins).not.toContain(BLOCK_ORIGINS.fallback);
    const types = new Set<string>();
    schema
      .nodeFromJSON({ type: 'doc', content: loaded.content })
      .descendants(node => {
        types.add(node.type.name);
      });
    for (const name of [
      'wikilink',
      'image',
      'table',
      'callout',
      'tableOfContents',
      'databaseEmbed',
      'taskItem',
      'codeBlock'
    ]) {
      expect(types).toContain(name);
    }
  });
});

describe('wiki-links', () => {
  it('renders a chip with its label, state and link role', () => {
    const editor = openEditor('See [[Plan|the plan]] and [[Nope]]\n');
    const chips = editor.view.dom.querySelectorAll('span[data-wikilink]');
    expect([...chips].map(chip => chip.textContent)).toEqual([
      'the plan',
      'Nope'
    ]);
    expect(chips[0].className).toContain('cm-wikilink-chip--resolved');
    expect(chips[1].className).toContain('cm-wikilink-chip--unresolved');
    expect(chips[0].getAttribute('role')).toBe('link');
  });

  it('opens the target on click without changing the note', () => {
    const runtime = testRuntime();
    const editor = openEditor('See [[ Plan |x]]\n', { runtime });
    const chip = element<HTMLElement>(editor, 'span[data-wikilink]');
    chip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(runtime.onOpenWikilink).toHaveBeenCalledWith('Plan');
    expect(markdownOf(editor)).toBe('See [[ Plan |x]]\n');
  });

  it('turns `[[title]]` typed with its closing brackets into a chip', () => {
    const editor = openEditor('Hello\n');
    caretAfter(editor, 'Hello');
    type(editor, ' [[Plan|p]]');
    expect(markdownOf(editor)).toBe('Hello [[Plan|p]]\n');
    expect(editor.state.doc.child(0).lastChild?.type.name).toBe('wikilink');
  });

  it('keeps chips through an edit of their paragraph', () => {
    const editor = openEditor('a [[Plan]] b [[ x | y ]]\n');
    caretAfter(editor, ' b');
    type(editor, '!');
    expect(markdownOf(editor)).toBe('a [[Plan]] b! [[ x | y ]]\n');
  });
});

describe('`[[` autocomplete', () => {
  it('opens on `[[`, ranks titles, moves with arrows and inserts with Enter', () => {
    const editor = openEditor('Hello\n');
    caretAfter(editor, 'Hello');
    type(editor, ' [[pla');
    expect(activeSuggestion(editor.state)?.query).toBe('pla');
    const menu = editor.view.dom.parentElement?.querySelector(
      '.cm-tooltip-autocomplete li[aria-selected]'
    );
    expect(menu?.textContent).toBe('Plan');
    expect(press(editor, 'ArrowDown')).toBe(true);
    expect(press(editor, 'Enter')).toBe(true);
    expect(markdownOf(editor)).toBe('Hello [[Planning]]\n');
    expect(activeSuggestion(editor.state)).toBeNull();
    type(editor, '!');
    expect(markdownOf(editor)).toBe('Hello [[Planning]]!\n');
  });

  it('wraps from the first option to the last', () => {
    const editor = openEditor('x\n');
    caretAfter(editor, 'x');
    type(editor, ' [[pla');
    press(editor, 'ArrowUp');
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe('x [[Big plan]]\n');
  });

  it('swallows a `]]` already after the caret', () => {
    const editor = openEditor('x [[]]\n');
    caretAfter(editor, 'x [[');
    type(editor, 'Pl');
    press(editor, 'Enter');
    expect(markdownOf(editor)).toBe('x [[Plan]]\n');
  });

  it('Escape closes the list and leaves the typed text', () => {
    const editor = openEditor('x\n');
    caretAfter(editor, 'x');
    type(editor, ' [[pl');
    expect(press(editor, 'Escape')).toBe(true);
    expect(activeSuggestion(editor.state)).toBeNull();
    // Enter is a plain Enter again (a new block).
    expect(press(editor, 'Enter')).toBe(true);
    expect(markdownOf(editor)).toBe('x [[pl\n\n');
  });

  it('closes on `|` and never opens in code', () => {
    const editor = openEditor('x `code` y\n');
    caretAfter(editor, 'x');
    type(editor, ' [[pl|');
    expect(activeSuggestion(editor.state)).toBeNull();
    caretAfter(editor, 'cod');
    type(editor, '[[');
    expect(activeSuggestion(editor.state)).toBeNull();
  });

  it('does not open when the caret only moves into a `[[`', () => {
    const editor = openEditor('x [[pl y\n');
    caretAfter(editor, '[[pl');
    expect(activeSuggestion(editor.state)).toBeNull();
  });
});

describe('images', () => {
  const sized = `![Cat|300](notacion-image://${IMAGE_ID})`;

  it('lays out an image line as a block and running text as thumbnails', () => {
    const editor = openEditor(
      `${sized}\n\nText ![t](notacion-image://${IMAGE_ID}) here\n`
    );
    const images = editor.view.dom.querySelectorAll('.cm-lp-image');
    expect(images[0].className).toContain('cm-lp-image--block');
    expect(images[1].className).toBe('cm-lp-image');
    // A block image is no button: its hover actions open it.
    const blockImage = images[0].querySelector('img');
    expect(blockImage?.alt).toBe('Cat');
    expect(blockImage?.hasAttribute('role')).toBe(false);
    expect(blockImage?.hasAttribute('tabindex')).toBe(false);
    // A thumbnail has no room for actions: it is the button.
    const thumbnail = images[1].querySelector('img');
    expect(thumbnail?.getAttribute('role')).toBe('button');
    expect(thumbnail?.getAttribute('aria-label')).toBeTruthy();
    expect(thumbnail?.tabIndex).toBe(0);
    expect(images[1].querySelector('.cm-lp-image-actions')).toBeNull();
  });

  it('lays out a line of images as a row and a list image next to its marker', () => {
    const image = `![a](notacion-image://${IMAGE_ID})`;
    const editor = openEditor(`${image} ${image}\n\n- ${image}\n`);
    const rows = editor.view.dom.querySelectorAll('.cm-lp-image--row-item');
    expect(rows).toHaveLength(2);
    expect(editor.view.dom.querySelector('.cm-lp-image--list')).not.toBeNull();
  });

  it('shows the blocked chip for a remote image', () => {
    const editor = openEditor('![cat](https://example.com/c.png)\n');
    expect(
      element<HTMLElement>(editor, '.cm-lp-image-chip--blocked').textContent
    ).toBe('cat');
  });

  it('a click on a block image does not open the viewer', () => {
    const runtime = testRuntime();
    const editor = openEditor(`${sized}\n`, { runtime });
    const image = element<HTMLImageElement>(editor, '.cm-lp-image img');
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0
    });
    image.dispatchEvent(press);
    image.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    image.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    expect(press.defaultPrevented).toBe(true);
    expect(runtime.onOpenImage).not.toHaveBeenCalled();
    expect(markdownOf(editor)).toBe(`${sized}\n`);
  });

  it('opens the viewer from the Open image hover action', () => {
    const runtime = testRuntime({
      imageOpenLabel: alt => `Open image: ${alt}`
    });
    const editor = openEditor(`Intro\n\n${sized}\n`, { runtime });
    caretAfter(editor, 'Intro');
    const caret = editor.state.selection.from;
    const actions = element<HTMLElement>(editor, '.cm-lp-image-actions');
    const button = actions.firstElementChild;
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('No Open image button');
    }
    // First of the hover actions, before Copy image and "⋯".
    expect(button.className).toBe('cm-lp-image-open');
    expect([...actions.children].map(child => child.className)).toEqual([
      'cm-lp-image-open',
      'cm-lp-image-copy',
      'cm-lp-image-options'
    ]);
    expect(button.type).toBe('button');
    expect(button.title).toBe('Open image: Cat');
    expect(button.getAttribute('aria-label')).toBe('Open image: Cat');
    expect(button.querySelector('svg')).not.toBeNull();
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0
    });
    button.dispatchEvent(press);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(press.defaultPrevented).toBe(true);
    expect(runtime.onOpenImage).toHaveBeenCalledOnce();
    expect(runtime.onOpenImage).toHaveBeenCalledWith(`blob:${IMAGE_ID}`, 'Cat');
    // Neither selected nor written; the caret stays in the text.
    expect(markdownOf(editor)).toBe(`Intro\n\n${sized}\n`);
    expect(editor.state.selection.from).toBe(caret);
    expect(
      editor.view.dom.querySelector('.cm-lp-image-frame--selected')
    ).toBeNull();
  });

  it('a thumbnail still opens the viewer on click, Enter or Space', () => {
    const runtime = testRuntime();
    const editor = openEditor(`See ![t](notacion-image://${IMAGE_ID}) here\n`, {
      runtime
    });
    const thumbnail = element<HTMLImageElement>(editor, '.cm-lp-image img');
    thumbnail.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(runtime.onOpenImage).toHaveBeenLastCalledWith(
      `blob:${IMAGE_ID}`,
      't'
    );
    for (const key of ['Enter', ' ']) {
      thumbnail.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );
    }
    expect(runtime.onOpenImage).toHaveBeenCalledTimes(3);
    expect(markdownOf(editor)).toBe(
      `See ![t](notacion-image://${IMAGE_ID}) here\n`
    );
  });

  it('a size preset rewrites only `|N`, as one undo step', () => {
    const editor = openEditor(`Intro\n\n${sized}\n`);
    element<HTMLElement>(
      editor,
      '.cm-lp-image-size[data-choice="original"]'
    ).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(markdownOf(editor)).toBe(
      `Intro\n\n![Cat](notacion-image://${IMAGE_ID})\n`
    );
    editor.commands.undo();
    expect(markdownOf(editor)).toBe(`Intro\n\n${sized}\n`);
  });

  it('a double-click on a resize bar resets the width', () => {
    const editor = openEditor(`${sized}\n`);
    element<HTMLElement>(editor, '.cm-lp-image-bar--right').dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true })
    );
    expect(markdownOf(editor)).toBe(`![Cat](notacion-image://${IMAGE_ID})\n`);
  });
});

describe('tables', () => {
  it('renders formatted cells, chips and alignment', () => {
    const editor = openEditor('| **b** | [[Plan]] |\n| :-: | - |\n| x | y |\n');
    const cells = editor.view.dom.querySelectorAll('.cm-lp-table th');
    expect([...cells].map(cell => cell.textContent)).toEqual(['b', 'Plan']);
    expect(cells[0].querySelector('strong')?.textContent).toBe('b');
    expect(cells[1].querySelector('span[data-wikilink]')).not.toBeNull();
    expect(cells[0].className).toContain('cm-lp-align-center');
  });

  it('typing in a cell writes the regenerated table at once', () => {
    const table = '| A | B |\n|:--|--:|\n| 1 | 2 |\n';
    const editor = openEditor(table);
    caretAfter(editor, '1');
    type(editor, 'x');
    expect(markdownOf(editor)).toBe('| A | B |\n| :--- | ---: |\n| 1x | 2 |\n');
    editor.commands.undo();
    expect(markdownOf(editor)).toBe(table);
  });

  it('keeps empty cells in their column', () => {
    const editor = openEditor('| a | b | c |\n| - | - | - |\n| x |  | z |\n');
    const cells = editor.view.dom.querySelectorAll('.cm-lp-table td');
    expect([...cells].map(cell => cell.textContent)).toEqual(['x', '', 'z']);
  });
});

describe('callouts', () => {
  function captureHeader() {
    const mounted: CalloutHeaderHostOptions[] = [];
    const runtime = testRuntime({
      mountCalloutHeader: (_host, options) => {
        mounted.push(options);
        return () => undefined;
      }
    });
    return { mounted, runtime };
  }

  it('mounts the header with the marker and tints the box', () => {
    const { mounted, runtime } = captureHeader();
    const editor = openEditor('> [!callout blue pin]\n> Body\n', { runtime });
    expect(mounted[0].marker).toEqual({ color: 'blue', icon: 'pin' });
    expect(
      element<HTMLElement>(editor, '.block-editor__callout').className
    ).toContain('block-editor__callout--blue');
  });

  it('a new color or icon rewrites only the marker line', () => {
    const { mounted, runtime } = captureHeader();
    const source = '>[!CALLOUT Blue Pin]\n>Body **b**\n>\n>- item\n';
    const editor = openEditor(source, { runtime });
    mounted[0].onChange({ color: 'green', icon: 'rocket' });
    expect(markdownOf(editor)).toBe(
      '>[!callout green rocket]\n>Body **b**\n>\n>- item\n'
    );
    expect(mounted[mounted.length - 1].marker).toEqual({
      color: 'green',
      icon: 'rocket'
    });
  });

  it('typing in the body edits the body, keeping the marker as written', () => {
    const editor = openEditor('> [!callout yellow warning]\n> Body\n');
    caretAfter(editor, 'Body');
    type(editor, ' text');
    expect(markdownOf(editor)).toBe(
      '> [!callout yellow warning]\n> Body text\n'
    );
  });

  it('a click on the header background puts the caret in the body', () => {
    const { mounted, runtime } = captureHeader();
    const editor = openEditor('Intro\n\n> [!callout]\n', { runtime });
    mounted[0].onActivate?.();
    const { $from } = editor.state.selection;
    expect($from.node(1).type.name).toBe('callout');
    type(editor, 'x');
    expect(markdownOf(editor)).toBe('Intro\n\n> [!callout]\n> x\n');
  });
});

describe('table of contents', () => {
  const note = '[TOC]\n\n# One\n\n## Two **b** [[Plan|alias]]\n\n# Three\n';

  it('lists the headings as a numbered outline', () => {
    const editor = openEditor(note);
    const entries = editor.view.dom.querySelectorAll('.cm-lp-toc-entry');
    expect([...entries].map(entry => entry.textContent)).toEqual([
      '1.One',
      '1.1Two b alias',
      '2.Three'
    ]);
  });

  it('updates as headings change and jumps to a heading on click', () => {
    const editor = openEditor(note);
    caretAfter(editor, 'Three');
    type(editor, '!');
    const entries = editor.view.dom.querySelectorAll('.cm-lp-toc-entry');
    expect(entries[2].textContent).toBe('2.Three!');
    entries[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const { $from } = editor.state.selection;
    expect($from.parent.type.name).toBe('heading');
    expect($from.parentOffset).toBe(0);
    expect($from.parent.textContent).toContain('Two');
  });

  it('shows the empty message without headings', () => {
    const editor = openEditor('[toc]\n\nText\n');
    expect(editor.view.dom.querySelector('.cm-lp-toc-empty')).not.toBeNull();
  });
});

describe('database embeds', () => {
  it('mounts the database table for the fence id and never writes', () => {
    const runtime = testRuntime();
    const fence =
      '~~~notacion-database\n8d2e3f4a-5b6c-4d7e-9f80-a1b2c3d4e5f6\n~~~\n';
    const editor = openEditor(fence, { runtime });
    expect(runtime.mountDatabaseBlock).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      '8d2e3f4a-5b6c-4d7e-9f80-a1b2c3d4e5f6'
    );
    expect(markdownOf(editor)).toBe(fence);
  });
});

describe('rarer constructs', () => {
  it('toggling a `[X]` task keeps the capital when checked again', () => {
    const editor = openEditor('- [X] done\n- [ ] open\n');
    const box = element<HTMLInputElement>(editor, 'input[type="checkbox"]');
    box.click();
    expect(markdownOf(editor)).toBe('- [ ] done\n- [ ] open\n');
    element<HTMLInputElement>(editor, 'input[type="checkbox"]').click();
    expect(markdownOf(editor)).toBe('- [X] done\n- [ ] open\n');
  });

  it('editing a heading keeps its indent and closing marks', () => {
    const editor = openEditor('  ## Title ##\n');
    caretAfter(editor, 'Title');
    type(editor, '!');
    expect(markdownOf(editor)).toBe('  ## Title! ##\n');
  });

  it('editing a setext heading keeps its underline', () => {
    const editor = openEditor('Title\n=====\n\nText\n');
    caretAfter(editor, 'Title');
    type(editor, '!');
    expect(markdownOf(editor)).toBe('Title!\n=====\n\nText\n');
  });

  it('editing indented code keeps it indented', () => {
    const editor = openEditor('Text\n\n    code\n');
    caretAfter(editor, 'code');
    type(editor, '!');
    expect(markdownOf(editor)).toBe('Text\n\n    code!\n');
  });
});
