// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import {
  LAYOUT_LEFT,
  hoverAt,
  layOutBlocks,
  layoutRowTop,
  pointer
} from '../../block-editor/block-editor-test-harness';
import { noteMessages } from '../../messages';
import { createLinkPreviewCache } from '../../model/link-preview-cache';
import { buildLinkTitleIndex } from '../../model/link-resolution';
import { insertAtSelection } from '../../model/text-insertion';
import { BlockEditor } from './block-editor';
import type { BlockEditorProps } from './block-editor';
import type {
  MarkdownEditorHandle,
  MarkdownEditorLabels
} from './markdown-editor';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOTE = '# Title\n\nSome **bold** text\n\n- [ ] task\n- [x] done\n';

const messages = noteMessages.workspace;

/** The labels the note workspace gives the editor. */
const LABELS: MarkdownEditorLabels = {
  codeBlock: noteMessages.codeBlock,
  blockedImage: messages.remoteImageBlocked,
  brokenImage: messages.imageUnavailable,
  taskCheckbox: messages.taskCheckbox,
  tocTitle: messages.tocTitle,
  tocEmpty: messages.tocEmpty,
  imageResize: messages.imageResize,
  tableColumnResize: messages.tableColumnResize,
  tableAddRow: messages.tableAddRow,
  tableAddRowTitle: messages.tableAddRowTitle,
  imageOpen: messages.imageOpen,
  imageOptions: messages.imageOptions,
  imageCopy: {
    copy: messages.imageCopy,
    copied: messages.imageCopied,
    failed: messages.imageCopyFailed
  },
  imageWidth: messages.imageWidth,
  imageSize: messages.imageSize,
  wikilinkTitle: target => target,
  linkChipName: noteMessages.linkChip.name,
  formatting: noteMessages.formatting,
  callout: noteMessages.callout,
  find: noteMessages.find,
  pageLink: noteMessages.pageLink
};

const IMAGE = '![](autumn-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)';

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(overrides: Partial<BlockEditorProps> = {}) {
  const props: BlockEditorProps = {
    value: NOTE,
    ariaLabel: 'Note content',
    placeholder: 'Start writing…',
    labels: LABELS,
    linkIndex: buildLinkTitleIndex([]),
    resolveImageSource: () => null,
    onChange: vi.fn(),
    onBlur: vi.fn(),
    onImageFiles: vi.fn(),
    onOpenLink: vi.fn(),
    onOpenWikilink: vi.fn(),
    onOpenNote: vi.fn(),
    onCreateDatabase: vi.fn(() => Promise.resolve('db-1')),
    onCreateMeeting: vi.fn(() => Promise.resolve('meeting-1')),
    onMeetingNotInserted: vi.fn(),
    onUnsupported: vi.fn(),
    ...overrides
  };
  const handleRef = createRef<MarkdownEditorHandle>();
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  const draw = (next: Partial<BlockEditorProps>) =>
    act(() =>
      currentRoot.render(
        <BlockEditor {...props} {...next} handleRef={handleRef} />
      )
    );
  draw({});
  const element = host.querySelector<HTMLElement & { editor?: Editor }>(
    '.ProseMirror'
  );
  const editor = element?.editor;
  if (!editor) {
    throw new Error('The block editor did not mount.');
  }
  return { props, handleRef, editor, draw };
}

describe('BlockEditor', () => {
  it('loads a note without writing it', () => {
    const { props, editor } = render();
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onUnsupported).not.toHaveBeenCalled();
    expect(editor.state.doc.childCount).toBe(3);
  });

  it('reports an edit as the note with only that block changed', () => {
    const { props, editor } = render();
    act(() => {
      editor.commands.insertContentAt(1, 'New ');
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      '# New Title\n\nSome **bold** text\n\n- [ ] task\n- [x] done\n'
    );
  });

  it('applies an external change without echoing it as an edit', () => {
    const { props, editor, draw } = render();
    const changed = NOTE.replace('Some', 'Other');
    draw({ value: changed });
    expect(props.onChange).not.toHaveBeenCalled();
    expect(editor.state.doc.child(1).textContent).toBe('Other bold text');
    // Undo never reverts an external change.
    act(() => {
      editor.commands.undo();
    });
    expect(editor.state.doc.child(1).textContent).toBe('Other bold text');
  });

  it('hands out the caret as its Markdown offset and inserts images there', () => {
    const { props, handleRef, editor } = render();
    const handle = handleRef.current;
    if (!handle) {
      throw new Error('No handle');
    }
    // The caret after "So" in "Some **bold** text".
    act(() => {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          TextSelection.create(
            editor.state.doc,
            editor.state.doc.child(0).nodeSize + 3
          )
        )
      );
    });
    const selection = handle.getSelection();
    expect(selection).toEqual({ start: 11, end: 11 });
    // What the workspace computes (the Live editor's insertion).
    const next = insertAtSelection(NOTE, 11, 11, IMAGE, true);
    expect(next.value).toBe(
      `# Title\n\nSo\n\n${IMAGE}\n\nme **bold** text\n\n- [ ] task\n- [x] done\n`
    );
    act(() => handle.applyEdit(next.value, next.cursor));
    expect(props.onChange).toHaveBeenLastCalledWith(next.value);
    // The image is a paragraph of its own, between the two halves.
    const { doc } = editor.state;
    expect(doc.child(1).textContent).toBe('So');
    const paragraph = doc.child(2);
    expect(paragraph.childCount).toBe(1);
    expect(paragraph.child(0).type.name).toBe('image');
    expect(doc.child(3).textContent).toBe('me bold text');
    expect(editor.view.dom.querySelector('.cm-lp-image')?.className).toContain(
      'cm-lp-image--block'
    );
    // The caret is right after the image.
    expect(editor.state.selection.$from.parent).toBe(paragraph);
    expect(editor.state.selection.$from.nodeBefore?.type.name).toBe('image');
  });

  it('keeps an image pasted right above `---` a block image (no setext heading)', () => {
    const { props, handleRef, editor } = render({
      value: 'texto\n\n\n---\n',
      resolveImageSource: src =>
        src.startsWith('autumn-image://') ? src : null
    });
    const handle = handleRef.current;
    if (!handle) {
      throw new Error('No handle');
    }
    // The caret on the empty line (a spacer) right above the rule.
    act(() => {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          TextSelection.create(
            editor.state.doc,
            editor.state.doc.child(0).nodeSize + 1
          )
        )
      );
    });
    const selection = handle.getSelection();
    expect(selection).toEqual({ start: 7, end: 7 });
    const next = insertAtSelection(
      'texto\n\n\n---\n',
      selection.start,
      selection.end,
      IMAGE,
      true
    );
    expect(next.value).toBe(`texto\n\n${IMAGE}\n\n---\n`);
    act(() => handle.applyEdit(next.value, next.cursor));
    expect(props.onChange).toHaveBeenLastCalledWith(next.value);
    const { doc } = editor.state;
    expect(
      Array.from({ length: doc.childCount }, (_, index) =>
        doc.child(index)
      ).map(node => node.type.name)
    ).toEqual(['paragraph', 'paragraph', 'horizontalRule']);
    expect(doc.child(1).child(0).type.name).toBe('image');
    const image = editor.view.dom.querySelector('.cm-lp-image');
    expect(image?.className).toContain('cm-lp-image--block');
    expect(image?.querySelector('.cm-lp-image-actions')).not.toBeNull();
    expect(editor.view.dom.querySelector('hr')).not.toBeNull();
  });

  it('inserts images after the caret block when the caret is not in text', () => {
    const { props, handleRef, editor } = render({
      value: '| a |\n| - |\n| 1 |\n\nAfter\n'
    });
    const handle = handleRef.current;
    if (!handle) {
      throw new Error('No handle');
    }
    act(() => {
      editor.commands.setNodeSelection(0);
    });
    const selection = handle.getSelection();
    expect(selection).toEqual({ start: 17, end: 17 });
    const next = insertAtSelection(
      '| a |\n| - |\n| 1 |\n\nAfter\n',
      selection.start,
      selection.end,
      IMAGE,
      true
    );
    act(() => handle.applyEdit(next.value, next.cursor));
    expect(props.onChange).toHaveBeenLastCalledWith(
      `| a |\n| - |\n| 1 |\n\n${IMAGE}\n\nAfter\n`
    );
  });

  it('opens a wiki-link chip with a click', () => {
    const { props, editor } = render({
      value: 'See [[Plan|the plan]] now\n',
      linkIndex: buildLinkTitleIndex([
        { id: 'n1', title: 'Plan', createdAt: 1 }
      ])
    });
    const chip = editor.view.dom.querySelector<HTMLElement>(
      'span[data-wikilink]'
    );
    expect(chip?.textContent).toBe('the plan');
    expect(chip?.getAttribute('role')).toBe('link');
    expect(chip?.className).toContain('cm-wikilink-chip--resolved');
    act(() => {
      chip?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      chip?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(props.onOpenWikilink).toHaveBeenCalledWith('Plan');
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('restyles chips when the note titles change', () => {
    const { editor, draw } = render({ value: 'See [[Later]]\n' });
    const chip = () =>
      editor.view.dom.querySelector<HTMLElement>('span[data-wikilink]');
    expect(chip()?.className).toContain('cm-wikilink-chip--unresolved');
    draw({
      linkIndex: buildLinkTitleIndex([
        { id: 'n2', title: 'Later', createdAt: 1 }
      ])
    });
    expect(chip()?.className).toContain('cm-wikilink-chip--resolved');
  });

  it('creates a database for /database and inserts its block', async () => {
    const { props, editor } = render({ value: 'Intro\n' });
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/data');
    });
    const handled = editor.view.someProp('handleKeyDown', handler =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(handled).toBe(true);
    expect(props.onCreateDatabase).toHaveBeenCalledOnce();
    await act(async () => {
      await Promise.resolve();
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      'Intro\n\n```autumn-database\ndb-1\n```\n'
    );
  });

  it('creates a child page for /page, inserts its block and reports it', async () => {
    const pageId = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    const onCreatePage = vi.fn(() => Promise.resolve(pageId));
    const onPageCreated = vi.fn();
    const { props, editor } = render({
      value: 'Intro\n',
      onCreatePage,
      onPageCreated
    });
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/page');
    });
    const handled = editor.view.someProp('handleKeyDown', handler =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(handled).toBe(true);
    expect(onCreatePage).toHaveBeenCalledOnce();
    await act(async () => {
      await Promise.resolve();
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- page: ${pageId} -->\n\n`
    );
    expect(onPageCreated).toHaveBeenCalledWith(pageId);
  });

  it('inserts the block of the meeting /meeting created, with the caret after it', async () => {
    const meetingId = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    const onCreateMeeting = vi.fn(() => Promise.resolve(meetingId));
    const { props, editor } = render({ value: 'Intro\n', onCreateMeeting });
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/meeting');
    });
    editor.view.someProp('handleKeyDown', handler =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(onCreateMeeting).toHaveBeenCalledOnce();
    await act(async () => {
      await Promise.resolve();
    });
    // An empty line after the block holds the caret.
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- meeting: ${meetingId} -->\n\n`
    );
    // Typing goes after the block instead of replacing it.
    act(() => {
      editor.commands.insertContent('After');
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- meeting: ${meetingId} -->\n\nAfter\n`
    );
  });

  it('puts the caret after a database block inserted at the end', async () => {
    const databaseId = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
    const { props, editor } = render({
      value: 'Intro\n',
      onCreateDatabase: vi.fn(() => Promise.resolve(databaseId))
    });
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/database');
    });
    editor.view.someProp('handleKeyDown', handler =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      editor.commands.insertContent('After');
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n\`\`\`autumn-database\n${databaseId}\n\`\`\`\n\nAfter\n`
    );
  });

  it('hands back a meeting whose block could not be inserted (editor gone)', async () => {
    const meetingId = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    let resolve: (id: string) => void = () => undefined;
    const onCreateMeeting = vi.fn(
      () => new Promise<string>(done => (resolve = done))
    );
    const onMeetingNotInserted = vi.fn();
    const { editor } = render({
      value: 'Intro\n',
      onCreateMeeting,
      onMeetingNotInserted
    });
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/meeting');
    });
    editor.view.someProp('handleKeyDown', handler =>
      handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
    );
    expect(onCreateMeeting).toHaveBeenCalledOnce();
    act(() => root?.unmount());
    root = null;
    await act(async () => {
      resolve(meetingId);
      await Promise.resolve();
    });
    expect(onMeetingNotInserted).toHaveBeenCalledWith(meetingId);
  });

  it('asks before a page block is removed; apply removes it, otherwise it stays', () => {
    const pageId = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    const value = `Intro\n\n<!-- page: ${pageId} -->\n`;
    const requests: Array<{ noteIds: string[]; apply: () => boolean }> = [];
    const { props, editor } = render({
      value,
      linkIndex: buildLinkTitleIndex([
        { id: pageId, title: 'Plan', createdAt: 1 }
      ]),
      onPageBlocksRemoved: request => requests.push(request)
    });
    const removeAll = () =>
      act(() => {
        editor.view.dispatch(
          editor.state.tr.delete(0, editor.state.doc.content.size)
        );
      });

    removeAll();
    expect(requests.map(request => request.noteIds)).toEqual([[pageId]]);
    expect(editor.view.dom.textContent).toContain('Plan');
    expect(props.onChange).not.toHaveBeenCalled();

    // A second edit since: the first request no longer applies.
    act(() => {
      editor.commands.focus('start');
      editor.commands.insertContent('x');
    });
    expect(requests[0]?.apply()).toBe(false);
    expect(editor.view.dom.textContent).toContain('Plan');

    removeAll();
    let isApplied = false;
    act(() => {
      isApplied = requests[1]?.apply() ?? false;
    });
    expect(isApplied).toBe(true);
    expect(props.onChange).toHaveBeenLastCalledWith('');
  });

  it('sends files picked for /image through the image flow', () => {
    const { props, editor } = render({ value: 'Intro\n' });
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) {
      throw new Error('No file input');
    }
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    act(() => {
      editor.commands.focus('end');
      editor.commands.enter();
      editor.commands.insertContent('/img');
      editor.view.someProp('handleKeyDown', handler =>
        handler(editor.view, new KeyboardEvent('keydown', { key: 'Enter' }))
      );
    });
    expect(click).toHaveBeenCalledOnce();
    const file = new File(['x'], 'a.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true
    });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(props.onImageFiles).toHaveBeenCalledWith([file], {
      start: 7,
      end: 7
    });
  });
});

/** Types into a React-controlled input. */
function fillInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function keydown(target: Element, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init
    })
  );
}

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

function selectWord(editor: Editor, word: string) {
  let from = -1;
  editor.state.doc.descendants((node, position) => {
    if (from === -1 && node.isText && node.text?.includes(word)) {
      from = position + (node.text?.indexOf(word) ?? 0);
    }
  });
  act(() => {
    editor.view.focus();
    editor.view.dispatch(
      editor.state.tr.setSelection(
        TextSelection.create(editor.state.doc, from, from + word.length)
      )
    );
  });
}

describe('BlockEditor selection toolbar', () => {
  it('shows Live’s buttons, tooltips and shortcuts over a selection', () => {
    const { editor } = render();
    selectWord(editor, 'bold');
    const toolbar = document.querySelector('[role="toolbar"]');
    expect(toolbar?.getAttribute('aria-label')).toBe('Formatting');
    const buttons = [...(toolbar?.querySelectorAll('button') ?? [])];
    expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
      'Bold',
      'Italic',
      'Strikethrough',
      'Underline',
      'Inline code',
      'Highlight',
      'Text color',
      'Link',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Quote',
      'Bulleted list',
      'Task list'
    ]);
    expect(buttons[0].getAttribute('data-tooltip')).toBe(
      isMac ? 'Bold (⌘B)' : 'Bold (Ctrl+B)'
    );
    expect(buttons[0].getAttribute('aria-keyshortcuts')).toBe(
      isMac ? 'Meta+B' : 'Control+B'
    );
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[5].getAttribute('aria-expanded')).toBe('false');
  });

  it('applies a button and keeps the selection', () => {
    const { props, editor } = render();
    selectWord(editor, 'bold');
    const italic = document.querySelector<HTMLButtonElement>(
      '[role="toolbar"] button[aria-label="Italic"]'
    );
    act(() => italic?.click());
    expect(props.onChange).toHaveBeenLastCalledWith(
      '# Title\n\nSome ***bold*** text\n\n- [ ] task\n- [x] done\n'
    );
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('bold');
  });

  it('opens the highlight colors and applies one', () => {
    const { props, editor } = render();
    selectWord(editor, 'text');
    act(() =>
      document
        .querySelector<HTMLButtonElement>('button[aria-label="Highlight"]')
        ?.click()
    );
    const menu = document.querySelector('[role="toolbar"]');
    expect(menu?.getAttribute('aria-label')).toBe('Highlight color');
    const labels = [...(menu?.querySelectorAll('button') ?? [])].map(button =>
      button.getAttribute('aria-label')
    );
    expect(labels[0]).toBe('Back to formatting');
    expect(labels).toHaveLength(10);
    act(() =>
      menu
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Green highlight"]'
        )
        ?.click()
    );
    expect(props.onChange).toHaveBeenLastCalledWith(
      '# Title\n\nSome **bold** =={green}text==\n\n- [ ] task\n- [x] done\n'
    );
  });

  it('hides while a mouse selection is dragged and when the editor blurs', () => {
    const { editor } = render();
    selectWord(editor, 'bold');
    act(() => {
      editor.view.dom.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0 })
      );
    });
    // The drag selects text: still hidden until the button is released.
    selectWord(editor, 'text');
    expect(document.querySelector('[role="toolbar"]')).toBeNull();
    act(() => {
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
    act(() => {
      (editor.view.dom as HTMLElement).blur();
    });
    expect(document.querySelector('[role="toolbar"]')).toBeNull();
  });

  it('Escape hides it until the selection changes', () => {
    const { editor } = render();
    selectWord(editor, 'bold');
    expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
    act(() => keydown(editor.view.dom, 'Escape'));
    expect(document.querySelector('[role="toolbar"]')).toBeNull();
    selectWord(editor, 'text');
    expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
  });

  it('shows only the inline tools in a table cell and formats the cell', () => {
    const { props, editor } = render({
      value: 'Some text\n\n| Name | Note |\n| --- | --- |\n| apple | pie |\n'
    });
    selectWord(editor, 'apple');
    const buttons = [
      ...document.querySelectorAll('[role="toolbar"] button')
    ].map(button => button.getAttribute('aria-label'));
    expect(buttons).toEqual([
      'Bold',
      'Italic',
      'Strikethrough',
      'Underline',
      'Inline code',
      'Highlight',
      'Text color',
      'Link'
    ]);
    act(() =>
      document
        .querySelector<HTMLButtonElement>(
          '[role="toolbar"] button[aria-label="Underline"]'
        )
        ?.click()
    );
    expect(props.onChange).toHaveBeenLastCalledWith(
      'Some text\n\n| Name | Note |\n| --- | --- |\n| ++apple++ | pie |\n'
    );
    selectWord(editor, 'Some');
    expect(
      document.querySelectorAll('[role="toolbar"] button').length
    ).toBeGreaterThan(7);
  });
});

describe('BlockEditor link field and find', () => {
  it('⌘+click opens a link; a plain click does not', () => {
    const { props, editor } = render({
      value: 'Go to [site](https://example.com) now\n'
    });
    const link = editor.view.dom.querySelector('a');
    if (!link) {
      throw new Error('No link');
    }
    const position = editor.view.posAtDOM(link, 0) + 1;
    const plain = new MouseEvent('click', { bubbles: true });
    const withModifier = new MouseEvent('click', {
      bubbles: true,
      metaKey: true,
      ctrlKey: true
    });
    for (const event of [plain, withModifier]) {
      editor.view.someProp('handleClick', handler =>
        handler(editor.view, position, event)
      );
    }
    expect(props.onOpenLink).toHaveBeenCalledOnce();
    expect(props.onOpenLink).toHaveBeenCalledWith('https://example.com');
  });

  it('⌘K opens the URL field with the placeholder selected', () => {
    const { props, editor } = render();
    selectWord(editor, 'text');
    act(() =>
      keydown(
        editor.view.dom,
        'k',
        isMac ? { metaKey: true } : { ctrlKey: true }
      )
    );
    const field = document.querySelector<HTMLInputElement>(
      '.link-url-field input'
    );
    expect(field?.value).toBe('url');
    expect(field?.getAttribute('aria-label')).toBe('Link');
    expect(document.activeElement).toBe(field);
    if (!field) {
      return;
    }
    act(() => fillInput(field, 'https://a.b'));
    act(() => keydown(field, 'Enter'));
    expect(props.onChange).toHaveBeenLastCalledWith(
      '# Title\n\nSome **bold** [text](https://a.b)\n\n- [ ] task\n- [x] done\n'
    );
    expect(document.querySelector('.link-url-field')).toBeNull();
  });

  it('opens the find bar, counts, steps and closes back to the text', () => {
    const { handleRef, editor } = render({
      value: 'one two one\n\nthree one\n'
    });
    let isOpen = false;
    act(() => {
      isOpen = handleRef.current?.openFind() ?? false;
    });
    expect(isOpen).toBe(true);
    const bar = document.querySelector('[role="search"]');
    expect(bar?.getAttribute('aria-label')).toBe('Find in note');
    const field = bar?.querySelector<HTMLInputElement>('input');
    if (!field) {
      throw new Error('No find field');
    }
    expect(document.activeElement).toBe(field);
    act(() => fillInput(field, 'one'));
    const count = () => bar?.querySelector('[role="status"]')?.textContent;
    expect(count()).toBe('1 of 3');
    act(() => keydown(field, 'Enter'));
    expect(count()).toBe('2 of 3');
    act(() => keydown(field, 'Enter', { shiftKey: true }));
    expect(count()).toBe('1 of 3');
    act(() => keydown(field, 'Escape'));
    expect(document.querySelector('[role="search"]')).toBeNull();
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('one');
  });
});

describe('BlockEditor block handle and menu', () => {
  const BLOCKS = 'One\n\nTwo **bold**\n\n- item\n';

  /** Renders `value`, lays it out and hovers block `index`'s first line. */
  async function hovered(value: string, index: number) {
    const rendered = render({ value });
    layOutBlocks(rendered.editor);
    await act(async () => {
      await hoverAt(LAYOUT_LEFT - 20, layoutRowTop(index) + 10);
    });
    return rendered;
  }

  function handleButtons() {
    const host = document.querySelector('.block-editor__handle-host');
    const [add, grip] = [...(host?.querySelectorAll('button') ?? [])];
    if (!add || !grip) {
      throw new Error('No block handle');
    }
    return { host, add, grip };
  }

  function menuItems(
    menu: Element | null = document.querySelector('.ui-menu')
  ) {
    return [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  }

  function clickWithoutFocus(button: HTMLElement, init: MouseEventInit = {}) {
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      ...init
    });
    button.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
  }

  it('shows "+" and ⋮⋮ with names and tooltips, and no Tab stops', async () => {
    await hovered(BLOCKS, 1);
    const { add, grip } = handleButtons();
    expect(add.getAttribute('aria-label')).toBe('Add a block below');
    expect(add.getAttribute('title')).toContain('-click to add a block above');
    expect(grip.getAttribute('aria-label')).toBe('Block options');
    expect(grip.getAttribute('title')).toContain('Drag to move');
    expect(grip.getAttribute('aria-haspopup')).toBe('menu');
    expect(grip.getAttribute('aria-expanded')).toBe('false');
    expect(grip.getAttribute('aria-keyshortcuts')).toBe('Shift+F10');
    expect(add.tabIndex).toBe(-1);
    expect(grip.tabIndex).toBe(-1);
  });

  it('⋮⋮ opens the block menu with the block selected; Duplicate acts on it', async () => {
    const { editor, props } = await hovered(BLOCKS, 1);
    const { grip } = handleButtons();
    act(() => clickWithoutFocus(grip));
    const menu = document.querySelector('.ui-menu');
    expect(menu?.getAttribute('role')).toBe('menu');
    expect(menu?.getAttribute('aria-label')).toBe('Block options');
    expect(grip.getAttribute('aria-expanded')).toBe('true');
    expect(
      editor.view.dom.children[1]?.classList.contains(
        'block-editor__block--selected'
      )
    ).toBe(true);
    const items = menuItems(menu);
    expect(
      items.map(item => item.querySelector('.ui-menu__label')?.textContent)
    ).toEqual(['Turn into', 'Duplicate', 'Move up', 'Move down', 'Delete']);
    const shortcuts = items.map(
      item => item.querySelector('.ui-menu__shortcut')?.textContent ?? null
    );
    expect(shortcuts).toEqual(
      isMac
        ? [null, '⌥⇧↓', '⌥↑', '⌥↓', '⇧⌘K']
        : [null, 'Alt+Shift+↓', 'Alt+↑', 'Alt+↓', 'Ctrl+Shift+K']
    );
    expect(items[2].getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp');
    // The menu opens in its "Search actions…" field.
    const search = menu?.querySelector<HTMLInputElement>(
      '.ui-menu__search-field'
    );
    expect(search?.placeholder).toBe('Search actions…');
    expect(document.activeElement).toBe(search);
    act(() => items[1].click());
    expect(props.onChange).toHaveBeenLastCalledWith(
      'One\n\nTwo **bold**\n\nTwo **bold**\n\n- item\n'
    );
    expect(document.querySelector('.ui-menu')).toBeNull();
    expect(document.activeElement).toBe(editor.view.dom);
    expect(
      editor.view.dom.querySelector('.block-editor__block--selected')
    ).toBeNull();
  });

  it('Turn into → Heading 2, from the submenu', async () => {
    const { props } = await hovered(BLOCKS, 1);
    act(() => clickWithoutFocus(handleButtons().grip));
    act(() => menuItems()[0].click());
    const submenu = document.querySelectorAll('.ui-menu')[1] ?? null;
    const kinds = menuItems(submenu);
    expect(
      kinds.map(item => item.querySelector('.ui-menu__label')?.textContent)
    ).toEqual([
      'Text',
      'Heading 1',
      'Heading 2',
      'Heading 3',
      'Bulleted list',
      'Numbered list',
      'Task list',
      'Quote',
      'Code block',
      'Callout'
    ]);
    expect(kinds[0].getAttribute('aria-checked')).toBe('true');
    act(() => kinds[2].click());
    expect(props.onChange).toHaveBeenLastCalledWith(
      'One\n\n## Two **bold**\n\n- item\n'
    );
  });

  it('a list item has its own handle; Move up is off for the first item', async () => {
    const { props } = await hovered('- a\n- b\n', 0);
    act(() => clickWithoutFocus(handleButtons().grip));
    const items = menuItems();
    const moveUp = items.find(
      item => item.querySelector('.ui-menu__label')?.textContent === 'Move up'
    );
    expect(moveUp?.disabled).toBe(true);
    act(() =>
      items
        .find(
          item =>
            item.querySelector('.ui-menu__label')?.textContent === 'Move down'
        )
        ?.click()
    );
    expect(props.onChange).toHaveBeenLastCalledWith('- b\n- a\n');
  });

  it('⇧F10 opens the menu of the caret block; Escape gives the text the focus back', async () => {
    const { editor, props } = render({ value: BLOCKS });
    layOutBlocks(editor);
    act(() => {
      editor.commands.focus();
      editor.view.dispatch(
        editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 3))
      );
    });
    act(() => keydown(editor.view.dom, 'F10', { shiftKey: true }));
    const menu = document.querySelector('.ui-menu');
    expect(menu).not.toBeNull();
    expect(document.activeElement?.closest('.ui-menu')).toBe(menu);
    expect(handleButtons().grip.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      keydown(document.activeElement ?? document.body, 'Escape');
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(document.querySelector('.ui-menu')).toBeNull();
    expect(document.activeElement).toBe(editor.view.dom);
    expect(editor.state.selection.from).toBe(3);
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('"+" adds an empty line below with the / menu, keeping the focus', async () => {
    const { editor, props } = await hovered(BLOCKS, 0);
    act(() => editor.commands.focus());
    act(() => clickWithoutFocus(handleButtons().add));
    const list = document.querySelector<HTMLElement>(
      '.cm-tooltip-autocomplete'
    );
    expect(list?.hidden).toBe(false);
    expect(list?.querySelectorAll('li')).toHaveLength(21);
    expect(document.activeElement).toBe(editor.view.dom);
    expect(props.onChange).toHaveBeenLastCalledWith(
      'One\n\n\nTwo **bold**\n\n- item\n'
    );
    act(() => keydown(editor.view.dom, 'Enter'));
    act(() => {
      editor.commands.insertContent('Head');
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      'One\n\n# Head\n\nTwo **bold**\n\n- item\n'
    );
  });

  it('Option/Alt-click on "+" adds above', async () => {
    const { props } = await hovered(BLOCKS, 1);
    act(() => clickWithoutFocus(handleButtons().add, { altKey: true }));
    expect(props.onChange).toHaveBeenLastCalledWith(
      'One\n\n\nTwo **bold**\n\n- item\n'
    );
  });

  it('dragging ⋮⋮ moves the block and its click opens no menu', async () => {
    const { props } = await hovered(BLOCKS, 0);
    const { grip } = handleButtons();
    act(() => {
      grip.dispatchEvent(pointer('pointerdown', LAYOUT_LEFT - 20, 110));
      document.dispatchEvent(pointer('pointermove', LAYOUT_LEFT, 185));
      document.dispatchEvent(pointer('pointerup', LAYOUT_LEFT, 185));
      grip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      'Two **bold**\n\nOne\n\n- item\n'
    );
    expect(document.querySelector('.ui-menu')).toBeNull();
  });

  it('hides while the selection toolbar shows', async () => {
    const { editor } = await hovered(BLOCKS, 1);
    expect(handleButtons().host?.getAttribute('style')).not.toContain('hidden');
    selectWord(editor, 'bold');
    expect(document.querySelector('[role="toolbar"]')).not.toBeNull();
    expect((handleButtons().host as HTMLElement | null)?.style.visibility).toBe(
      'hidden'
    );
  });
});

describe('link chips', () => {
  it('shows bare URLs as chips fed by the link previews; a double click opens them', async () => {
    const fetchPreview = vi.fn(() =>
      Promise.resolve({ title: 'The post', faviconUrl: null })
    );
    const linkPreviews = createLinkPreviewCache(fetchPreview);
    const note = 'Read https://example.com/post today\n';
    const { props, editor } = render({ value: note, linkPreviews });
    expect(fetchPreview).toHaveBeenCalledWith('https://example.com/post');
    await act(async () => {
      await Promise.resolve();
    });
    const chip = editor.view.dom.querySelector('span[data-link-chip]');
    expect(chip?.textContent).toBe('The post');
    chip?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    expect(props.onOpenLink).not.toHaveBeenCalled();
    chip?.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true })
    );
    expect(props.onOpenLink).toHaveBeenCalledWith('https://example.com/post');
    expect(props.onChange).not.toHaveBeenCalled();
    expect(props.onUnsupported).not.toHaveBeenCalled();
  });
});

describe('BlockEditor table menus', () => {
  const TABLE = '| A | B |\n| --- | --- |\n| 1 | 2 |';
  const NOTE_WITH_TABLE = `Intro\n\n${TABLE}\n\nOutro\n`;
  const MENU_KEY = isMac
    ? { metaKey: true, altKey: true }
    : { ctrlKey: true, altKey: true };

  /** Renders the note with the caret in the cell holding `text`. */
  function withCaretIn(
    text: string,
    overrides: Partial<BlockEditorProps> = {}
  ) {
    const rendered = render({ value: NOTE_WITH_TABLE, ...overrides });
    const { editor } = rendered;
    let at = -1;
    editor.state.doc.descendants((node, position) => {
      if (at === -1 && node.isText && node.text === text) {
        at = position + 1;
      }
    });
    act(() => {
      editor.commands.focus();
      editor.view.dispatch(
        editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at))
      );
    });
    return rendered;
  }

  function openMenu() {
    return document.querySelector<HTMLElement>('.ui-menu');
  }

  function labelsOf(menu: Element | null): string[] {
    return [...(menu?.querySelectorAll('[role^="menuitem"]') ?? [])].map(
      item => item.querySelector('.ui-menu__label')?.textContent ?? ''
    );
  }

  function itemNamed(label: string, menu = openMenu()): HTMLButtonElement {
    const item = [
      ...(menu?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])
    ].find(
      candidate =>
        candidate.querySelector('.ui-menu__label')?.textContent === label
    );
    if (!item) {
      throw new Error(`No item ${label}`);
    }
    return item;
  }

  it('the row menu key opens the row menu, in its search field', () => {
    const { editor } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'r', MENU_KEY));
    const menu = openMenu();
    expect(menu?.getAttribute('aria-label')).toBe('Row options');
    expect(labelsOf(menu)).toEqual([
      'Header row',
      'Color',
      'Insert above',
      'Insert below',
      'Duplicate',
      'Clear contents',
      'Delete'
    ]);
    expect(document.activeElement).toBe(
      menu?.querySelector('.ui-menu__search-field')
    );
    expect(itemNamed('Header row').getAttribute('role')).toBe(
      'menuitemcheckbox'
    );
    expect(itemNamed('Header row').getAttribute('aria-checked')).toBe('true');
  });

  it('the search field filters the menu; Enter runs the first match', async () => {
    const { editor, props } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'r', MENU_KEY));
    const field = openMenu()?.querySelector<HTMLInputElement>(
      '.ui-menu__search-field'
    );
    if (!field) {
      throw new Error('No search field');
    }
    act(() => fillInput(field, 'zzz'));
    expect(labelsOf(openMenu())).toEqual([]);
    expect(openMenu()?.textContent).toContain('No matching actions');
    act(() => fillInput(field, 'BELOW'));
    expect(labelsOf(openMenu())).toEqual(['Insert below']);
    await act(async () => {
      keydown(field, 'Enter');
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(openMenu()).toBeNull();
    expect(props.onChange).toHaveBeenLastCalledWith(
      'Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |\n\nOutro\n'
    );
  });

  it('ArrowDown moves from the search field into the items', () => {
    const { editor } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'r', MENU_KEY));
    const field = openMenu()?.querySelector('.ui-menu__search-field');
    act(() => keydown(field ?? document.body, 'ArrowDown'));
    expect(document.activeElement).toBe(itemNamed('Header row'));
  });

  it('the header switch flips in place; the menu stays open', () => {
    const { editor, props } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'r', MENU_KEY));
    act(() => itemNamed('Header row').click());
    expect(openMenu()).not.toBeNull();
    expect(itemNamed('Header row').getAttribute('aria-checked')).toBe('false');
    // The row keeps its pill (the menu's anchor) and its outline.
    const pill = document.querySelector<HTMLElement>(
      '.block-editor__table-handle--row'
    );
    expect(pill?.hidden).toBe(false);
    expect(pill?.getAttribute('aria-expanded')).toBe('true');
    expect(
      document.querySelector<HTMLElement>('.block-editor__table-outline')
        ?.hidden
    ).toBe(false);
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- table-style: header-row=off -->\n${TABLE}\n\nOutro\n`
    );
  });

  it('Color › Blue tints the row', () => {
    const { editor, props } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'r', MENU_KEY));
    act(() => itemNamed('Color').click());
    const submenu = document.querySelectorAll('.ui-menu')[1] ?? null;
    expect(labelsOf(submenu)).toEqual([
      'Default',
      'Yellow',
      'Orange',
      'Red',
      'Pink',
      'Purple',
      'Blue',
      'Teal',
      'Green',
      'Gray'
    ]);
    expect(
      itemNamed('Default', submenu as HTMLElement).getAttribute('aria-checked')
    ).toBe('true');
    act(() => itemNamed('Blue', submenu as HTMLElement).click());
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- table-style: row-colors=1:blue -->\n${TABLE}\n\nOutro\n`
    );
  });

  it('the column menu key opens the column menu; Delete removes the column', () => {
    const { editor, props } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'c', MENU_KEY));
    expect(openMenu()?.getAttribute('aria-label')).toBe('Column options');
    expect(labelsOf(openMenu())).toEqual([
      'Header column',
      'Color',
      'Insert left',
      'Insert right',
      'Duplicate',
      'Clear contents',
      'Delete'
    ]);
    act(() => itemNamed('Delete').click());
    expect(props.onChange).toHaveBeenLastCalledWith(
      'Intro\n\n| A |\n| --- |\n| 1 |\n\nOutro\n'
    );
  });

  it('a table’s block menu starts with its Table section', () => {
    const { editor } = withCaretIn('2', {
      onCreateDatabaseFromTable: vi.fn(() => Promise.resolve('db'))
    });
    act(() => keydown(editor.view.dom, 'F10', { shiftKey: true }));
    const menu = openMenu();
    expect(menu?.querySelector('.ui-menu__heading')?.textContent).toBe('Table');
    expect(labelsOf(menu)).toEqual([
      'Turn into database',
      'Fit to width',
      'Header row',
      'Header column',
      'Duplicate',
      'Move up',
      'Move down',
      'Delete'
    ]);
    expect(
      editor.view.dom
        .querySelector('.cm-lp-table')
        ?.classList.contains('block-editor__block--selected')
    ).toBe(true);
  });

  it('offers no Turn into database without a way to create one', () => {
    const { editor } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'F10', { shiftKey: true }));
    expect(labelsOf(openMenu())).not.toContain('Turn into database');
  });

  it('Turn into database creates it from the cells and puts its block in place of the table', async () => {
    const databaseId = '0e8400e2-9b1d-41d4-a716-446655440000';
    const onCreateDatabaseFromTable = vi.fn(() => Promise.resolve(databaseId));
    const { editor, props } = withCaretIn('2', { onCreateDatabaseFromTable });
    act(() => keydown(editor.view.dom, 'F10', { shiftKey: true }));
    await act(async () => {
      itemNamed('Turn into database').click();
      await Promise.resolve();
    });
    expect(onCreateDatabaseFromTable).toHaveBeenCalledWith({
      columns: ['B'],
      rows: [{ title: '1', values: ['2'] }]
    });
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n\`\`\`autumn-database\n${databaseId}\n\`\`\`\n\nOutro\n`
    );
  });

  it('Header column from the block menu flips in place', () => {
    const { editor, props } = withCaretIn('2');
    act(() => keydown(editor.view.dom, 'F10', { shiftKey: true }));
    act(() => itemNamed('Header column').click());
    expect(openMenu()).not.toBeNull();
    expect(itemNamed('Header column').getAttribute('aria-checked')).toBe(
      'true'
    );
    expect(props.onChange).toHaveBeenLastCalledWith(
      `Intro\n\n<!-- table-style: header-column=on -->\n${TABLE}\n\nOutro\n`
    );
  });
});
