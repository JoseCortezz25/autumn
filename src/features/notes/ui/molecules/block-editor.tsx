import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import type { Ref } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import type { EditorView } from '@tiptap/pm/view';
import { blockEditorSchema } from '../../block-editor/block-editor-schema';
import {
  insertMarkdownBlocks,
  markdownCaret,
  markdownSlice,
  sliceMarkdown
} from '../../block-editor/block-editor-commands';
import type { MarkdownCaret } from '../../block-editor/block-editor-commands';
import { createBlockEditorExtensions } from '../../block-editor/extensions/block-editor-extensions';
import { BLOCK_MARKS } from '../../block-editor/extensions/block-schema';
import {
  currentMarkdown,
  replaceMarkdownTransaction
} from '../../block-editor/extensions/markdown-sync';
import { loadBlockDocument } from '../../block-editor/markdown/block-document';
import type { MarkdownEditorHandle, TextSelection } from './markdown-editor';
import './block-editor.css';

export interface BlockEditorLabels {
  taskCheckbox: string;
}

export interface BlockEditorProps {
  value: string;
  ariaLabel: string;
  placeholder: string;
  labels: BlockEditorLabels;
  handleRef?: Ref<MarkdownEditorHandle>;
  /** Focus the editor once it is created (e.g. after `⌘E` while typing). */
  isAutoFocused?: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
  /** Image files pasted from the clipboard, with where to insert them. */
  onImageFiles: (files: File[], selection: TextSelection) => void;
  /** `⌘`/Ctrl+click on a link. */
  onOpenLink: (href: string) => void;
  /**
   * The note cannot be written back byte for byte by the block editor
   * (checked on load and after every external reload): the parent must show
   * it in the CodeMirror editor instead. Nothing has been written.
   */
  onUnsupported: () => void;
}

function imageFilesOf(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter(file =>
    file.type.startsWith('image/')
  );
}

function linkHrefAt(view: EditorView, position: number): string | null {
  const mark = view.state.doc
    .resolve(position)
    .marks()
    .find(candidate => candidate.type.name === BLOCK_MARKS.link);
  const href: unknown = mark?.attrs.href;
  return typeof href === 'string' && href !== '' ? href : null;
}

/**
 * Notion-like block editor (Tiptap) for the Live mode. The note stays
 * Markdown: it is loaded block by block (`block-editor/markdown`), and every
 * document change writes it back reusing the source of every untouched
 * block, so a note that is only viewed is never changed and an edit changes
 * only the edited block. Same contract as `MarkdownEditor` (value, onChange,
 * blur flush, imperative handle).
 */
export function BlockEditor(props: BlockEditorProps) {
  const { value, handleRef } = props;
  const propsRef = useRef(props);
  /** Last Markdown known to match the parent's `value`. */
  const syncedValueRef = useRef(value);
  /** The caret handed out by `getSelection`, for `applyEdit`. */
  const caretRef = useRef<MarkdownCaret | null>(null);

  useEffect(() => {
    propsRef.current = props;
  });

  const [initial] = useState(() => {
    const loaded = loadBlockDocument(value, blockEditorSchema());
    return {
      content: { type: 'doc', content: loaded.content },
      extensions: createBlockEditorExtensions({
        placeholder: props.placeholder,
        taskCheckboxLabel: props.labels.taskCheckbox,
        initialMarkdown: loaded.segmented
      })
    };
  });

  const editor = useEditor(
    {
      extensions: initial.extensions,
      content: initial.content,
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      // Static styles live in block-editor.css (strict CSP: no injected CSS).
      injectCSS: false,
      editorProps: {
        attributes: {
          class: 'block-editor__content',
          'aria-label': props.ariaLabel,
          'aria-multiline': 'true',
          role: 'textbox',
          spellcheck: 'true'
        },
        handleClick: (view, position, event) => {
          if (!(event.metaKey || event.ctrlKey)) {
            return false;
          }
          const href = linkHrefAt(view, position);
          if (!href) {
            return false;
          }
          event.preventDefault();
          propsRef.current.onOpenLink(href);
          return true;
        },
        handlePaste: (view, event) => {
          const files = imageFilesOf(event.clipboardData);
          if (files.length === 0) {
            return false;
          }
          const caret = markdownCaret(view.state);
          caretRef.current = caret;
          propsRef.current.onImageFiles(files, {
            start: caret.offset,
            end: caret.offset
          });
          return true;
        },
        clipboardTextParser: (text, _context, _plain, view) =>
          markdownSlice(text, view.state.schema),
        clipboardTextSerializer: slice => sliceMarkdown(slice)
      },
      onUpdate: ({ editor: current }) => {
        const markdown = currentMarkdown(current.state);
        if (markdown === null) {
          propsRef.current.onUnsupported();
          return;
        }
        if (markdown !== syncedValueRef.current) {
          syncedValueRef.current = markdown;
          propsRef.current.onChange(markdown);
        }
      },
      onBlur: () => propsRef.current.onBlur()
    },
    []
  );

  // The round-trip guard, on the editor's own document: an untouched note
  // must write back exactly as stored. Never saves.
  useLayoutEffect(() => {
    if (currentMarkdown(editor.state) !== syncedValueRef.current) {
      propsRef.current.onUnsupported();
      return;
    }
    if (propsRef.current.isAutoFocused) {
      editor.commands.focus();
    }
  }, [editor]);

  useEffect(() => {
    if (value === syncedValueRef.current) {
      return;
    }
    // External refresh (note reload, MCP edit, conflict reload): replace only
    // the blocks that changed, out of the undo history and without echoing
    // it back as an edit (no autosave).
    syncedValueRef.current = value;
    const transaction = replaceMarkdownTransaction(editor.state, value)
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true);
    editor.view.dispatch(transaction);
    if (currentMarkdown(editor.state) !== value) {
      propsRef.current.onUnsupported();
    }
  }, [value, editor]);

  useImperativeHandle(handleRef, () => blockEditorHandle(editor, caretRef));

  return (
    <div className="block-editor">
      <EditorContent editor={editor} />
    </div>
  );
}

/** The imperative surface the workspace uses (same as `MarkdownEditor`). */
function blockEditorHandle(
  editor: Editor,
  caretRef: { current: MarkdownCaret | null }
): MarkdownEditorHandle {
  return {
    focus: () => {
      editor.commands.focus();
    },
    getSelection: () => {
      const caret = markdownCaret(editor.state);
      caretRef.current = caret;
      return { start: caret.offset, end: caret.offset };
    },
    applyEdit: (nextValue, cursor) => {
      const current = currentMarkdown(editor.state);
      const caret = caretRef.current;
      if (current === null || nextValue === current) {
        editor.commands.focus();
        return;
      }
      const tail = current.length - (caret?.offset ?? 0);
      const isInsertionAtCaret =
        caret !== null &&
        cursor > caret.offset &&
        nextValue.length > current.length &&
        nextValue.startsWith(current.slice(0, caret.offset)) &&
        nextValue.endsWith(current.slice(caret.offset));
      // Markdown inserted where `getSelection` pointed (pasted or dropped
      // images) becomes blocks of its own after the caret's block.
      const transaction = isInsertionAtCaret
        ? insertMarkdownBlocks(
            editor.state,
            nextValue.slice(caret.offset, nextValue.length - tail),
            caret.index
          )
        : replaceMarkdownTransaction(editor.state, nextValue).scrollIntoView();
      caretRef.current = null;
      editor.view.dispatch(transaction);
      editor.commands.focus();
    },
    // Find in note is not in the block editor yet: `⌘F` falls back to the
    // sidebar search.
    openFind: () => false
  };
}
