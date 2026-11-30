// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { noteMessages } from '../messages';
import { createLinkPreviewCache } from '../model/link-preview-cache';
import type { LinkPreview } from '../model/link-preview-cache';
import { sliceMarkdown } from './block-editor-commands';
import {
  destroyTestEditors,
  markdownOf,
  openTestEditor,
  press,
  testRuntime
} from './block-editor-test-harness';
import type { BlockEditorRuntime } from './extensions/block-editor-runtime';
import {
  findSummaryOf,
  openFindInBlocks,
  setFindQuery
} from './extensions/find-in-note';
import {
  cancelLinkEdit,
  commitLinkEdit,
  linkFieldStateOf
} from './extensions/link-field';

/**
 * Link chips: bare URLs and `<autolinks>` shown as a favicon and a title
 * (or a name derived from the URL), opened with a double click, `⌘`+click
 * or Enter, edited through the `⌘K` field, found by find in note, copied
 * as their URL, and written back exactly as they were typed.
 */

afterEach(destroyTestEditors);

const SHAREPOINT =
  'https://contoso.sharepoint.com/sites/Team/Shared%20Documents/Forms/AllItems.aspx' +
  '?id=%2Fsites%2FTeam%2FShared%20Documents%2F01_GENERAL%20INFO&viewid=0f8fad5bd9cb469fa16570867728950e';

function chipRuntime(
  overrides: Partial<BlockEditorRuntime> = {}
): BlockEditorRuntime {
  return testRuntime({
    linkChipName: noteMessages.linkChip.name,
    ...overrides
  });
}

function chips(editor: Editor): HTMLElement[] {
  return [
    ...editor.view.dom.querySelectorAll<HTMLElement>('span[data-link-chip]')
  ];
}

function onlyChip(editor: Editor): HTMLElement {
  const [chip] = chips(editor);
  if (!chip) {
    throw new Error('No link chip');
  }
  return chip;
}

function labelOf(chip: HTMLElement): string {
  return (
    chip.querySelector('.block-editor__link-chip-label')?.textContent ?? ''
  );
}

/** Selects the first link chip, as a click or the arrow keys do. */
function selectChip(editor: Editor): number {
  let position = -1;
  editor.state.doc.descendants((node, at) => {
    if (position === -1 && node.type.name === 'linkChip') {
      position = at;
    }
    return position === -1;
  });
  editor.view.dispatch(
    editor.state.tr.setSelection(
      NodeSelection.create(editor.state.doc, position)
    )
  );
  return position;
}

function mouse(type: string, init: MouseEventInit = {}): MouseEvent {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...init
  });
}

/** Lets settled promises run their callbacks. */
async function flush(): Promise<void> {
  for (let step = 0; step < 4; step += 1) {
    await Promise.resolve();
  }
}

describe('rendering', () => {
  it('shows bare URLs and autolinks as chips, Markdown unchanged', () => {
    const note = `See ${SHAREPOINT} and <https://example.com/docs/Getting%20Started>.\n\nMail a@b.c or [text](https://x.y).\n`;
    const editor = openTestEditor(note, { runtime: chipRuntime() });
    expect(markdownOf(editor)).toBe(note);
    const [sharepoint, docs] = chips(editor);
    expect(chips(editor)).toHaveLength(2);
    expect(labelOf(sharepoint)).toBe('sharepoint.com · 01_GENERAL INFO');
    expect(sharepoint.title).toBe(SHAREPOINT);
    expect(labelOf(docs)).toBe('example.com · Getting Started');
    // Before (or without) a preview: the generic link icon.
    expect(sharepoint.querySelector('svg')).not.toBeNull();
    expect(sharepoint.querySelector('img')).toBeNull();
    // `[text](url)` and emails stay text.
    expect(
      editor.view.dom.querySelector('a.block-editor__link')
    ).not.toBeNull();
  });

  it('www. links get https:// in their tooltip and target', () => {
    const editor = openTestEditor('go www.example.org/team\n', {
      runtime: chipRuntime()
    });
    const chip = onlyChip(editor);
    expect(chip.title).toBe('https://www.example.org/team');
    expect(labelOf(chip)).toBe('example.org · team');
  });

  it('asks for the preview and updates the chip in place', async () => {
    let resolve: (preview: LinkPreview) => void = () => undefined;
    const fetchPreview = vi.fn(
      () =>
        new Promise<LinkPreview>(done => {
          resolve = done;
        })
    );
    const linkPreviews = createLinkPreviewCache(fetchPreview);
    const editor = openTestEditor('a https://example.com/post b\n', {
      runtime: chipRuntime({ linkPreviews })
    });
    const chip = onlyChip(editor);
    expect(fetchPreview).toHaveBeenCalledWith('https://example.com/post');
    expect(labelOf(chip)).toBe('example.com · post');

    resolve({
      title: 'A post title',
      faviconUrl: 'notacion-favicon://localhost/abc'
    });
    await flush();
    expect(onlyChip(editor)).toBe(chip);
    expect(labelOf(chip)).toBe('A post title');
    const favicon = chip.querySelector('img');
    expect(favicon?.getAttribute('src')).toBe(
      'notacion-favicon://localhost/abc'
    );
    expect(favicon?.getAttribute('width')).toBe('16');
    expect(markdownOf(editor)).toBe('a https://example.com/post b\n');
  });

  it('keeps the derived name and generic icon when the preview fails or has no title', async () => {
    const linkPreviews = createLinkPreviewCache(url =>
      url.includes('down')
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ title: null, faviconUrl: null })
    );
    const editor = openTestEditor(
      'https://down.example/a/report.pdf https://login.example/x/Board\n',
      { runtime: chipRuntime({ linkPreviews }) }
    );
    await flush();
    const [down, login] = chips(editor);
    expect(labelOf(down)).toBe('down.example · report.pdf');
    expect(labelOf(login)).toBe('login.example · Board');
    expect(down.querySelector('svg')).not.toBeNull();
    expect(login.querySelector('svg')).not.toBeNull();
  });
});

describe('opening', () => {
  it('a single click never opens the link', () => {
    const onOpenLink = vi.fn();
    const editor = openTestEditor('a https://example.com b\n', {
      runtime: chipRuntime({ onOpenLink })
    });
    const label = onlyChip(editor).querySelector('span:last-child');
    label?.dispatchEvent(mouse('click'));
    expect(onOpenLink).not.toHaveBeenCalled();
  });

  it('a double click opens the URL', () => {
    const onOpenLink = vi.fn();
    const editor = openTestEditor('a www.example.com b\n', {
      runtime: chipRuntime({ onOpenLink })
    });
    const event = mouse('dblclick');
    onlyChip(editor).querySelector('svg')?.dispatchEvent(event);
    expect(onOpenLink).toHaveBeenCalledWith('https://www.example.com/');
    expect(event.defaultPrevented).toBe(true);
  });

  it('⌘/Ctrl+click opens the URL', () => {
    const onOpenLink = vi.fn();
    const editor = openTestEditor('a https://example.com/x b\n', {
      runtime: chipRuntime({ onOpenLink })
    });
    onlyChip(editor).dispatchEvent(mouse('click', { metaKey: true }));
    onlyChip(editor).dispatchEvent(mouse('click', { ctrlKey: true }));
    expect(onOpenLink).toHaveBeenCalledTimes(2);
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com/x');
  });

  it('Enter on the selected chip opens it and keeps the note', () => {
    const onOpenLink = vi.fn();
    const note = '- item https://example.com/x\n';
    const editor = openTestEditor(note, {
      runtime: chipRuntime({ onOpenLink })
    });
    selectChip(editor);
    expect(press(editor, 'Enter')).toBe(true);
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com/x');
    expect(markdownOf(editor)).toBe(note);
  });

  it('Enter elsewhere is untouched', () => {
    const onOpenLink = vi.fn();
    const editor = openTestEditor('a https://example.com b\n', {
      runtime: chipRuntime({ onOpenLink })
    });
    editor.commands.setTextSelection(2);
    press(editor, 'Enter');
    expect(onOpenLink).not.toHaveBeenCalled();
  });
});

describe('editing the URL with ⌘K', () => {
  it('opens the field with the raw URL and changes it in place', () => {
    const editor = openTestEditor('a https://old.example/x b\n', {
      runtime: chipRuntime()
    });
    selectChip(editor);
    press(editor, 'k', { isMod: true });
    expect(linkFieldStateOf(editor.state).href).toBe('https://old.example/x');
    commitLinkEdit(editor.view, 'https://new.example/y');
    expect(markdownOf(editor)).toBe('a https://new.example/y b\n');
    expect(chips(editor)).toHaveLength(1);
    expect(linkFieldStateOf(editor.state).range).toBeNull();
  });

  it('keeps an autolink written as an autolink', () => {
    const editor = openTestEditor('a <https://old.example/> b\n', {
      runtime: chipRuntime()
    });
    selectChip(editor);
    press(editor, 'k', { isMod: true });
    commitLinkEdit(editor.view, 'https://new.example/');
    expect(markdownOf(editor)).toBe('a <https://new.example/> b\n');
  });

  it('a URL that is not chip material becomes a [url](url) link', () => {
    const editor = openTestEditor('a https://old.example/ b\n', {
      runtime: chipRuntime()
    });
    selectChip(editor);
    press(editor, 'k', { isMod: true });
    commitLinkEdit(editor.view, 'mailto:team@example.com');
    expect(markdownOf(editor)).toBe(
      'a [mailto:team@example.com](mailto:team@example.com) b\n'
    );
    expect(chips(editor)).toHaveLength(0);
  });

  it('an empty URL removes the chip; Escape keeps it selected', () => {
    const editor = openTestEditor('a https://old.example/ b\n', {
      runtime: chipRuntime()
    });
    const position = selectChip(editor);
    press(editor, 'k', { isMod: true });
    cancelLinkEdit(editor.view);
    // The chip is selected again (happy-dom reads the node selection back
    // from the DOM as a text selection over the chip).
    expect(editor.state.selection.from).toBe(position);
    expect(editor.state.selection.to).toBe(position + 1);
    expect(linkFieldStateOf(editor.state).range).toBeNull();
    expect(markdownOf(editor)).toBe('a https://old.example/ b\n');

    press(editor, 'k', { isMod: true });
    commitLinkEdit(editor.view, '');
    expect(markdownOf(editor)).toBe('a  b\n');
  });
});

describe('find, copy and paste', () => {
  it('find in note matches text inside the URL and selects the chip', () => {
    const editor = openTestEditor(`Folder: ${SHAREPOINT}\n`, {
      runtime: chipRuntime()
    });
    openFindInBlocks(editor.view);
    setFindQuery(editor.view, 'shared%20documents');
    expect(findSummaryOf(editor.state)?.matchCount).toBe(2);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    setFindQuery(editor.view, 'contoso');
    expect(findSummaryOf(editor.state)?.matchCount).toBe(1);
  });

  it('copying a chip copies its URL as written', () => {
    const editor = openTestEditor('a <https://example.com/x> b\n', {
      runtime: chipRuntime()
    });
    selectChip(editor);
    expect(sliceMarkdown(editor.state.selection.content())).toBe(
      '<https://example.com/x>'
    );
    editor.commands.selectAll();
    expect(sliceMarkdown(editor.state.selection.content())).toBe(
      'a <https://example.com/x> b'
    );
  });

  it('a pasted URL becomes a chip; pasted over a chip it replaces it', () => {
    const editor = openTestEditor('a \n', { runtime: chipRuntime() });
    editor.commands.setTextSelection(3);
    const paste = (text: string) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', text);
      editor.view.dom.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true
        })
      );
    };
    paste('https://example.com/pasted');
    expect(markdownOf(editor)).toBe('a https://example.com/pasted\n');
    expect(chips(editor)).toHaveLength(1);
    selectChip(editor);
    paste('https://example.com/other');
    expect(markdownOf(editor)).toBe('a https://example.com/other\n');
    expect(chips(editor)).toHaveLength(1);
  });

  it('chips in table cells and headings write back byte for byte', () => {
    const note =
      '# Links https://a.example/x\n\n| Site | Url |\n| --- | --- |\n| A | https://a.example/y |\n';
    const editor = openTestEditor(note, { runtime: chipRuntime() });
    expect(markdownOf(editor)).toBe(note);
    expect(chips(editor)).toHaveLength(2);
  });
});
