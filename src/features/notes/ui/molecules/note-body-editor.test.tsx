// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { EditorView } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenInBlockEditor } from '../../block-editor/block-editor-schema';
import { NoteBodyEditor } from './note-body-editor';
import { VimModeProvider } from '../../editor/vim-mode-context';
import type {
  MarkdownEditorLabels,
  MarkdownEditorProps
} from './markdown-editor';

vi.mock('../../block-editor/block-editor-schema', async importOriginal => {
  const original = await importOriginal<Record<string, unknown>>();
  return { ...original, canOpenInBlockEditor: vi.fn(() => true) };
});

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  vi.mocked(canOpenInBlockEditor).mockReturnValue(true);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(isLivePreview: boolean) {
  const props = {
    value: '# Note\n\ntext\n',
    isLivePreview,
    ariaLabel: 'Note content',
    placeholder: 'Start writing…',
    labels: { taskCheckbox: 'Toggle task' } as MarkdownEditorLabels,
    linkIndex: new Map(),
    resolveImageSource: () => null,
    onChange: vi.fn(),
    onBlur: vi.fn(),
    onImageFiles: vi.fn(),
    onOpenLink: vi.fn(),
    onOpenNote: vi.fn(),
    onCreateDatabase: vi.fn(),
    onOpenWikilink: vi.fn()
  } as unknown as MarkdownEditorProps;
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  const draw = (next: Partial<MarkdownEditorProps>) =>
    act(() => currentRoot.render(<NoteBodyEditor {...props} {...next} />));
  draw({});
  return { props, draw, host };
}

describe('NoteBodyEditor', () => {
  it('opens Live in the block editor when the round-trip guard allows it', () => {
    const { host: element } = render(true);
    expect(element.querySelector('.block-editor')).not.toBeNull();
  });

  it('opens Live in the CodeMirror editor when the guard refuses the note', () => {
    vi.mocked(canOpenInBlockEditor).mockReturnValue(false);
    const { host: element, props } = render(true);
    expect(element.querySelector('.block-editor')).toBeNull();
    expect(element.querySelector('.markdown-editor')).not.toBeNull();
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('switches engines with the mode and runs the guard on entering Live', () => {
    const { host: element, draw } = render(false);
    expect(element.querySelector('.block-editor')).toBeNull();
    draw({ isLivePreview: true });
    expect(element.querySelector('.block-editor')).not.toBeNull();
    expect(canOpenInBlockEditor).toHaveBeenLastCalledWith('# Note\n\ntext\n');
    draw({ isLivePreview: false });
    expect(element.querySelector('.block-editor')).toBeNull();
  });

  it('enables Vim in Live using CodeMirror and restores the block editor when disabled', () => {
    const { host: element, props } = render(true);
    const currentRoot = root;
    if (!currentRoot) throw new Error('Missing root');
    act(() =>
      currentRoot.render(
        <VimModeProvider enabled>
          <NoteBodyEditor {...props} />
        </VimModeProvider>
      )
    );
    expect(element.querySelector('.block-editor')).toBeNull();
    expect(element.querySelector('.cm-vimMode')).not.toBeNull();
    act(() =>
      currentRoot.render(
        <VimModeProvider enabled={false}>
          <NoteBodyEditor {...props} />
        </VimModeProvider>
      )
    );
    expect(element.querySelector('.block-editor')).not.toBeNull();
    expect(props.onChange).not.toHaveBeenCalled();
  });

  it('executes Vim normal-mode editing commands in the source editor', () => {
    const { host: element, props } = render(false);
    const currentRoot = root;
    if (!currentRoot) throw new Error('Missing root');
    act(() =>
      currentRoot.render(
        <VimModeProvider enabled>
          <NoteBodyEditor {...props} />
        </VimModeProvider>
      )
    );
    const content = element.querySelector<HTMLElement>('.cm-content');
    if (!content) throw new Error('Missing editor');
    const view = EditorView.findFromDOM(content);
    if (!view) throw new Error('Missing view');
    const cm = getCM(view);
    if (!cm) throw new Error('Missing Vim controller');
    act(() => Vim.handleKey(cm, 'x', 'test'));
    expect(view.state.doc.toString()).toBe(' Note\n\ntext\n');
    expect(props.onChange).toHaveBeenCalledWith(' Note\n\ntext\n');
  });
});
