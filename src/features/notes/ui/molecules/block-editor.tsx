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
import { GapCursor } from '@tiptap/pm/gapcursor';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { mountDatabaseBlock } from '@/features/databases';
import { blockEditorSchema } from '../../block-editor/block-editor-schema';
import {
  insertMarkdownBlocks,
  insertionTransaction,
  markdownCaret,
  markdownSelection,
  markdownSlice,
  sliceMarkdown
} from '../../block-editor/block-editor-commands';
import { createBlockEditorExtensions } from '../../block-editor/extensions/block-editor-extensions';
import type { BlockEditorRuntime } from '../../block-editor/extensions/block-editor-runtime';
import { BLOCK_MARKS } from '../../block-editor/extensions/block-schema';
import {
  currentMarkdown,
  replaceMarkdownTransaction
} from '../../block-editor/extensions/markdown-sync';
import {
  currentLinkIndex,
  setWikilinkIndex
} from '../../block-editor/extensions/wikilink-node';
import { loadBlockDocument } from '../../block-editor/markdown/block-document';
import type { ImageSizeChoice } from '../../editor/image-size';
import type { CalloutHeaderHostOptions } from '../../editor/live-preview-widgets';
import type {
  LinkResolution,
  LinkTitleIndex
} from '../../model/link-resolution';
import { mountCalloutHeader } from '../mount-callout-header';
import type {
  MarkdownEditorHandle,
  MarkdownEditorLabels,
  TextSelection
} from './markdown-editor';
import './block-editor.css';

export interface BlockEditorProps {
  value: string;
  ariaLabel: string;
  placeholder: string;
  labels: MarkdownEditorLabels;
  /** Note titles: styles `[[links]]` and feeds `[[` autocomplete. */
  linkIndex: LinkTitleIndex;
  handleRef?: Ref<MarkdownEditorHandle>;
  /** Focus the editor once it is created (e.g. after `⌘E` while typing). */
  isAutoFocused?: boolean;
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  onChange: (value: string) => void;
  onBlur: () => void;
  /** Image files pasted from the clipboard, with where to insert them. */
  onImageFiles: (files: File[], selection: TextSelection) => void;
  /** `⌘`/Ctrl+click on a link. */
  onOpenLink: (href: string) => void;
  /** Click on a `[[wiki-link]]` chip. */
  onOpenWikilink: (target: string) => void;
  /** Click (or Enter) on a rendered image; `src` is already resolved. */
  onOpenImage?: (src: string, alt: string) => void;
  /** Copies the image behind a `src` (called synchronously from the click). */
  onCopyImage?: (src: string) => Promise<void>;
  /** Opens a note (from an embedded database row). */
  onOpenNote: (noteId: string) => void;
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

/** Where `getSelection` pointed, for `applyEdit` to insert there. */
interface HandedSelection {
  start: number;
  end: number;
  /** Exact offsets (Markdown goes at the caret) or the caret block's end. */
  isExact: boolean;
  /** Top-level node of the caret (for an insertion after its block). */
  index: number;
}

function handedSelection(view: EditorView): HandedSelection {
  const exact = markdownSelection(view.state);
  const caret = markdownCaret(view.state);
  return exact
    ? { ...exact, isExact: true, index: caret.index }
    : {
        start: caret.offset,
        end: caret.offset,
        isExact: false,
        index: caret.index
      };
}

/**
 * The runtime of the rendered nodes, reading the latest props at call time.
 * A class instance on purpose: Tiptap deep-merges plain option objects
 * (which would read every getter once), but keeps instances by reference.
 */
class PropsRuntime implements BlockEditorRuntime {
  constructor(private readonly propsRef: { current: BlockEditorProps }) {}

  private get labels(): MarkdownEditorLabels {
    return this.propsRef.current.labels;
  }

  resolveImageSource = (src: string) =>
    this.propsRef.current.resolveImageSource(src);

  onOpenImage = (src: string, alt: string) =>
    this.propsRef.current.onOpenImage?.(src, alt);

  imageOpenLabel = (alt: string) => this.labels.imageOpen(alt);

  get imageOptionsLabel(): string {
    return this.labels.imageOptions;
  }

  onCopyImage = (src: string) =>
    this.propsRef.current.onCopyImage?.(src) ??
    Promise.reject(new Error('Copying images is unavailable.'));

  get imageCopyLabels(): BlockEditorRuntime['imageCopyLabels'] {
    return this.labels.imageCopy;
  }

  blockedImageLabel = (alt: string) => this.labels.blockedImage(alt);

  brokenImageLabel = (alt: string) => this.labels.brokenImage(alt);

  get imageResizeLabel(): string {
    return this.labels.imageResize;
  }

  imageWidthLabel = (width: number) => this.labels.imageWidth(width);

  get imageSizeToolbarLabel(): string {
    return this.labels.imageSize.toolbar;
  }

  imageSizeChoiceLabel = (choice: ImageSizeChoice) =>
    this.labels.imageSize.choices[choice];

  imageSizeChoiceTitle = (choice: ImageSizeChoice) =>
    this.labels.imageSize.titles[choice];

  onOpenWikilink = (target: string) =>
    this.propsRef.current.onOpenWikilink(target);

  wikilinkTitle = (target: string, resolution: LinkResolution) =>
    this.labels.wikilinkTitle(target, resolution);

  get tocTitle(): string {
    return this.labels.tocTitle;
  }

  get tocEmptyLabel(): string {
    return this.labels.tocEmpty;
  }

  mountCalloutHeader = (host: HTMLElement, options: CalloutHeaderHostOptions) =>
    mountCalloutHeader(host, { ...options, labels: this.labels.callout });

  mountDatabaseBlock = (host: HTMLElement, databaseId: string) =>
    mountDatabaseBlock(host, databaseId, {
      onOpenNote: noteId => this.propsRef.current.onOpenNote(noteId)
    });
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
  /** The selection handed out by `getSelection`, for `applyEdit`. */
  const selectionRef = useRef<HandedSelection | null>(null);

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
        initialMarkdown: loaded.segmented,
        runtime: new PropsRuntime(propsRef),
        linkIndex: props.linkIndex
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
          const selection = handedSelection(view);
          selectionRef.current = selection;
          propsRef.current.onImageFiles(files, {
            start: selection.start,
            end: selection.end
          });
          return true;
        },
        // Dropped files go to the workspace drop zone (inserted at the
        // caret); never let the editor read them as text.
        handleDrop: (_view, event) =>
          imageFilesOf(event.dataTransfer).length > 0,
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
    // A note starting with a table, a contents card or an embed starts with
    // that block selected: typing would replace it. Start before it instead.
    const { selection } = editor.state;
    if (selection instanceof NodeSelection && selection.from === 0) {
      editor.view.dispatch(
        editor.state.tr
          .setSelection(new GapCursor(editor.state.doc.resolve(0)))
          .setMeta('addToHistory', false)
      );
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

  const { linkIndex } = props;
  useEffect(() => {
    if (currentLinkIndex(editor.state) !== linkIndex) {
      editor.view.dispatch(setWikilinkIndex(editor.state.tr, linkIndex));
    }
  }, [linkIndex, editor]);

  useImperativeHandle(handleRef, () => blockEditorHandle(editor, selectionRef));

  return (
    <div className="block-editor">
      <EditorContent editor={editor} />
    </div>
  );
}

/** The imperative surface the workspace uses (same as `MarkdownEditor`). */
function blockEditorHandle(
  editor: Editor,
  selectionRef: { current: HandedSelection | null }
): MarkdownEditorHandle {
  return {
    focus: () => {
      editor.commands.focus();
    },
    getSelection: () => {
      const selection = handedSelection(editor.view);
      selectionRef.current = selection;
      return { start: selection.start, end: selection.end };
    },
    applyEdit: nextValue => {
      const current = currentMarkdown(editor.state);
      const selection = selectionRef.current;
      selectionRef.current = null;
      if (current === null || nextValue === current) {
        editor.commands.focus();
        return;
      }
      const tail = selection ? current.length - selection.end : 0;
      const isInsertion =
        selection !== null &&
        nextValue.length >= selection.start + tail &&
        nextValue.startsWith(current.slice(0, selection.start)) &&
        nextValue.endsWith(current.slice(selection.end));
      const inserted = isInsertion
        ? nextValue.slice(selection.start, nextValue.length - tail)
        : '';
      // Markdown inserted at the caret (pasted or dropped images) goes
      // where the Live editor puts it; with no exact caret, as blocks of its
      // own after the caret's block.
      const transaction = !isInsertion
        ? replaceMarkdownTransaction(editor.state, nextValue).scrollIntoView()
        : selection.isExact
          ? insertionTransaction(editor.state, nextValue, inserted)
          : insertMarkdownBlocks(editor.state, inserted, selection.index);
      editor.view.dispatch(transaction);
      editor.commands.focus();
    },
    // Find in note is not in the block editor yet: `⌘F` falls back to the
    // sidebar search.
    openFind: () => false
  };
}
