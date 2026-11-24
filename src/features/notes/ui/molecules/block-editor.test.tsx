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

  it('does not offer find in note yet', () => {
    const { handleRef } = render();
    expect(handleRef.current?.openFind()).toBe(false);
  });
});
