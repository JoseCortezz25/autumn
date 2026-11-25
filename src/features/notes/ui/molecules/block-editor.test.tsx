// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { noteMessages } from '../../messages';
import { buildLinkTitleIndex } from '../../model/link-resolution';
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
  formatting: noteMessages.formatting,
  callout: noteMessages.callout,
  find: noteMessages.find
};

const IMAGE = '![](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)';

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
    const next = `${NOTE.slice(0, 11)}\n${IMAGE}\n${NOTE.slice(11)}`;
    act(() => handle.applyEdit(next, 13 + IMAGE.length));
    expect(props.onChange).toHaveBeenLastCalledWith(next);
    const paragraph = editor.state.doc.child(1);
    expect(paragraph.child(2).type.name).toBe('image');
    // The caret is at the start of the line after the image.
    expect(editor.state.selection.$from.parent).toBe(paragraph);
    expect(editor.state.selection.$from.nodeAfter?.text).toBe('me ');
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
    act(() =>
      handle.applyEdit(
        `| a |\n| - |\n| 1 |\n${IMAGE}\n\nAfter\n`,
        18 + IMAGE.length
      )
    );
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
      'Intro\n\n```notacion-database\ndb-1\n```\n'
    );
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
