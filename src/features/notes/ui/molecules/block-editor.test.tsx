// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { BlockEditor } from './block-editor';
import type { BlockEditorProps } from './block-editor';
import type { MarkdownEditorHandle } from './markdown-editor';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOTE = '# Title\n\nSome **bold** text\n\n- [ ] task\n- [x] done\n';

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
    labels: { taskCheckbox: 'Toggle task' },
    onChange: vi.fn(),
    onBlur: vi.fn(),
    onImageFiles: vi.fn(),
    onOpenLink: vi.fn(),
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

  it('inserts Markdown given at the caret as blocks of its own', () => {
    const { props, handleRef } = render();
    const handle = handleRef.current;
    if (!handle) {
      throw new Error('No handle');
    }
    const selection = handle.getSelection();
    // The caret starts in the first block: its end in the Markdown.
    expect(selection).toEqual({ start: 7, end: 7 });
    const image = '![](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)';
    act(() =>
      handle.applyEdit(
        `${NOTE.slice(0, 7)}\n${image}${NOTE.slice(7)}`,
        8 + image.length
      )
    );
    expect(props.onChange).toHaveBeenLastCalledWith(
      `# Title\n\n${image}\n\nSome **bold** text\n\n- [ ] task\n- [x] done\n`
    );
  });

  it('does not offer find in note yet', () => {
    const { handleRef } = render();
    expect(handleRef.current?.openFind()).toBe(false);
  });
});
