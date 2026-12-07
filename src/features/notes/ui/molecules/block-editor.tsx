import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState
} from 'react';
import type { ChangeEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { GapCursor } from '@tiptap/pm/gapcursor';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { buildDatabaseBlock, mountDatabaseBlock } from '@/features/databases';
import { meetingMarker, mountMeetingBlock } from '@/features/meetings';
import { pageMarker } from '../../model/page-marker';
import { confirmPageRemoval } from '../../block-editor/extensions/page-link-node';
import type {
  PageLinkLabels,
  PageRemoval,
  PageRemovalRequest
} from '../../block-editor/extensions/page-link-node';
import type { TableDatabaseSource } from '@/features/databases';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import {
  turnIntoChoices,
  turnUnitInto
} from '../../block-editor/block-turn-into';
import {
  INSERT_SIDES,
  blockUnitAt,
  deleteUnitTransaction,
  duplicateUnitTransaction,
  isInColumn,
  layoutPositionOf,
  insertBlockNextTo,
  moveUnitStepTransaction
} from '../../block-editor/block-units';
import { blockEditorSchema } from '../../block-editor/block-editor-schema';
import {
  removeHighlightFormat,
  removeTextColorFormat,
  toggleBlockquoteFormat,
  toggleHeadingFormat,
  toggleHighlightFormat,
  toggleTextColorFormat,
  toggleInlineFormat,
  toggleListFormat
} from '../../block-editor/block-formatting';
import {
  insertBlocksAtCaret,
  insertMarkdownBlocks,
  insertionTransaction,
  markdownCaret,
  markdownSelection,
  markdownSlice,
  sliceMarkdown
} from '../../block-editor/block-editor-commands';
import { createBlockEditorExtensions } from '../../block-editor/extensions/block-editor-extensions';
import type {
  BlockEditorRuntime,
  BlockHandleChange,
  BlockLinkFieldChange,
  BlockToolbarChange
} from '../../block-editor/extensions/block-editor-runtime';
import {
  BLOCK_MENU_CLASS,
  blockHandleUnit,
  keepBlockSelected,
  consumeBlockDrag,
  selectBlockForMenu,
  selectedBlock,
  showBlockHandleAt,
  startBlockDrag
} from '../../block-editor/extensions/block-handle';
import { BLOCK_MARKS } from '../../block-editor/extensions/block-schema';
import type { ColumnLabels } from '../../block-editor/extensions/columns-node';
import {
  closeFindInBlocks,
  openFindInBlocks,
  setFindQuery,
  stepFind
} from '../../block-editor/extensions/find-in-note';
import {
  cancelLinkEdit,
  commitLinkEdit,
  startLinkEdit
} from '../../block-editor/extensions/link-field';
import { setToolbarFocus } from '../../block-editor/extensions/selection-toolbar';
import { fitTableToWidth } from '../../block-editor/extensions/table-column-resize';
import {
  TABLE_MENU_KEYS,
  closeTableMenu
} from '../../block-editor/extensions/table-handles';
import type {
  TableHandleLabels,
  TableMenuRequest
} from '../../block-editor/extensions/table-handles';
import {
  TABLE_AXES,
  TABLE_HEADERS,
  clearTableColumnTransaction,
  clearTableRowTransaction,
  deleteTableColumnTransaction,
  deleteTableRowTransaction,
  duplicateTableColumnTransaction,
  duplicateTableRowTransaction,
  insertTableColumnTransaction,
  insertTableRowTransaction,
  isTableHeaderOn,
  setTableColumnTintTransaction,
  setTableHeaderTransaction,
  setTableRowTintTransaction,
  tableNodeAt
} from '../../block-editor/extensions/table-structure';
import type { TableHeader } from '../../block-editor/extensions/table-structure';
import {
  positionOfNode,
  replaceTableWithDatabaseTransaction,
  tableDatabaseSource
} from '../../block-editor/table-database';
import { tableColumnTints } from '../../block-editor/markdown/block-markdown-renderer';
import { isTableTint } from '../../model/table-style';
import { openSlashMenuOnLine } from '../../block-editor/extensions/slash-menu';
import {
  currentMarkdown,
  replaceMarkdownTransaction
} from '../../block-editor/extensions/markdown-sync';
import {
  currentLinkIndex,
  setWikilinkIndex
} from '../../block-editor/extensions/wikilink-node';
import { loadBlockDocument } from '../../block-editor/markdown/block-document';
import type { FindSummary } from '../../editor/find-in-note-extension';
import { FIND_DIRECTIONS } from '../../editor/find-navigation';
import type { FindDirection } from '../../editor/find-navigation';
import type { FormattingLabels } from '../../editor/formatting-commands';
import {
  ariaShortcutKey,
  formatShortcutKey,
  isApplePlatform
} from '../../editor/formatting-shortcuts';
import { INLINE_FORMATS, LIST_KINDS } from '../../editor/formatting-transforms';
import type { ImageSizeChoice } from '../../editor/image-size';
import type {
  CalloutHeaderHostOptions,
  CodeBlockLabels
} from '../../editor/live-preview-widgets';
import type { DerivedLinkName } from '../../model/link-chip';
import { NO_LINK_PREVIEWS } from '../../model/link-preview-cache';
import type { LinkPreviewSource } from '../../model/link-preview-cache';
import type {
  LinkResolution,
  LinkTitleIndex
} from '../../model/link-resolution';
import {
  BLOCK_MENU_ACTIONS,
  BLOCK_MENU_KEY,
  blockMenuEntries
} from '../block-menu-layout';
import type { BlockMenuAction, BlockMenuLabels } from '../block-menu-layout';
import { mountCalloutHeader } from '../mount-callout-header';
import { TABLE_MENU_ACTIONS, tableMenuEntries } from '../table-menu-layout';
import type { TableMenuAction } from '../table-menu-layout';
import {
  HIGHLIGHT_REMOVE_ID,
  TEXT_COLOR_REMOVE_ID,
  highlightColorOfAction,
  textColorOfAction,
  selectionToolbarGroups
} from '../selection-toolbar-layout';
import { BlockHandle } from './block-handle';
import type { BlockHandleLabels } from './block-handle';
import { FindBar } from './find-bar';
import { LinkUrlField } from './link-url-field';
import type {
  MarkdownEditorHandle,
  MarkdownEditorLabels,
  TextSelection
} from './markdown-editor';
import { SelectionToolbar } from './selection-toolbar';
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
  /**
   * Opens an external link: `⌘`/Ctrl+click on a link; double click, `⌘`/Ctrl+click
   * or Enter on a link chip.
   */
  onOpenLink: (href: string) => void;
  /** Page titles and favicons of link chips (none: chips show derived names). */
  linkPreviews?: LinkPreviewSource;
  /** Click on a `[[wiki-link]]` chip. */
  onOpenWikilink: (target: string) => void;
  /** Click (or Enter) on a rendered image; `src` is already resolved. */
  onOpenImage?: (src: string, alt: string) => void;
  /** Copies the image behind a `src` (called synchronously from the click). */
  onCopyImage?: (src: string) => Promise<void>;
  /** Opens a note (from an embedded database row). */
  onOpenNote: (noteId: string) => void;
  /** Creates the database a `/database` command inserts; rejects when it cannot. */
  onCreateDatabase: () => Promise<string>;
  /**
   * Creates the meeting a `/meeting` command inserts (hosted by this note);
   * resolves with its id, rejects when it cannot.
   */
  onCreateMeeting: () => Promise<string>;
  /**
   * The meeting `/meeting` created could not be shown: the editor went away
   * (note switched or closed) before it was created. The caller deletes it,
   * so no meeting is left without a block.
   */
  onMeetingNotInserted: (meetingId: string) => void;
  /**
   * Creates a database from a table ("Turn into database" in a table's
   * block menu); resolves with its id, rejects when it cannot. Without it
   * the item is not offered.
   */
  onCreateDatabaseFromTable?: (source: TableDatabaseSource) => Promise<string>;
  /**
   * Creates the child page a `/page` command inserts; resolves with its id,
   * rejects when it cannot. Without it `/page` does nothing.
   */
  onCreatePage?: () => Promise<string>;
  /** `/page` inserted the block of the page it created (`noteId`). */
  onPageCreated?: (noteId: string) => void;
  /**
   * An edit removed page blocks: it is held back until the parent confirms
   * and calls `apply`. Without it the edit applies at once.
   */
  onPageBlocksRemoved?: (request: PageRemovalRequest) => void;
  /**
   * The note cannot be written back byte for byte by the block editor
   * (checked on load and after every external reload): the parent must show
   * it in the CodeMirror editor instead. Nothing has been written.
   */
  onUnsupported: () => void;
}

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';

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
  /** Document position after the caret's block (for an insertion there). */
  insertAt: number;
}

function handedSelection(view: EditorView): HandedSelection {
  const exact = markdownSelection(view.state);
  const caret = markdownCaret(view.state);
  return exact
    ? { ...exact, isExact: true, insertAt: caret.insertAt }
    : {
        start: caret.offset,
        end: caret.offset,
        isExact: false,
        insertAt: caret.insertAt
      };
}

/**
 * The runtime of the rendered nodes, reading the latest props at call time.
 * A class instance on purpose: Tiptap deep-merges plain option objects
 * (which would read every getter once), but keeps instances by reference.
 */
/** What the editing UI (toolbar, link field, find, `/image`, `/database`, block handle) reports to the component. */
interface BlockEditorUi {
  onRequestImage: () => void;
  onRequestDatabase: () => void;
  onRequestMeeting: () => void;
  onRequestPage: () => void;
  onPageBlocksRemoved: (removal: PageRemoval) => void;
  onSelectionToolbarChange: (change: BlockToolbarChange) => void;
  onLinkFieldChange: (change: BlockLinkFieldChange) => void;
  onFindChange: (summary: FindSummary | null) => void;
  onBlockHandleChange: (change: BlockHandleChange) => void;
  onBlockMenuRequest: (unitPosition: number) => void;
  onTableMenuRequest: (request: TableMenuRequest | null) => void;
}

class PropsRuntime implements BlockEditorRuntime {
  constructor(
    private readonly propsRef: { current: BlockEditorProps },
    private readonly uiRef: { current: BlockEditorUi }
  ) {}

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

  get tableColumnResizeLabel(): string {
    return this.labels.tableColumnResize;
  }

  get tableAddRowLabel(): string {
    return this.labels.tableAddRow;
  }

  get tableAddRowTitle(): string {
    return this.labels.tableAddRowTitle;
  }

  get tableHandleLabels(): TableHandleLabels {
    const labels = this.labels.formatting.tableMenu;
    const isMac = isApplePlatform();
    return {
      row: labels.rowHandle,
      rowTitle: labels.rowHandleTitle(
        formatShortcutKey(TABLE_MENU_KEYS.row, isMac)
      ),
      rowShortcut: ariaShortcutKey(TABLE_MENU_KEYS.row, isMac),
      column: labels.columnHandle,
      columnTitle: labels.columnHandleTitle(
        formatShortcutKey(TABLE_MENU_KEYS.column, isMac)
      ),
      columnShortcut: ariaShortcutKey(TABLE_MENU_KEYS.column, isMac)
    };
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

  onOpenLink = (href: string) => this.propsRef.current.onOpenLink(href);

  get linkPreviews(): LinkPreviewSource {
    return this.propsRef.current.linkPreviews ?? NO_LINK_PREVIEWS;
  }

  linkChipName = (name: DerivedLinkName) => this.labels.linkChipName(name);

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

  mountMeetingBlock = (host: HTMLElement, meetingId: string) =>
    mountMeetingBlock(host, meetingId);

  get codeBlock(): CodeBlockLabels {
    return this.labels.codeBlock;
  }

  get formattingLabels(): FormattingLabels {
    const labels = this.labels.formatting;
    return {
      tableHeader: labels.tableHeader,
      calloutPlaceholder: this.labels.callout.placeholder,
      linkUrlPlaceholder: labels.linkUrlPlaceholder,
      slashCommands: labels.slashCommands
    };
  }

  get columnLabels(): ColumnLabels {
    return this.labels.formatting.columns;
  }

  onRequestImage = () => this.uiRef.current.onRequestImage();

  onRequestDatabase = () => this.uiRef.current.onRequestDatabase();

  onRequestMeeting = () => this.uiRef.current.onRequestMeeting();

  get pageLinkLabels(): PageLinkLabels {
    return this.labels.pageLink;
  }

  onRequestPage = () => this.uiRef.current.onRequestPage();

  onOpenPage = (noteId: string) => this.propsRef.current.onOpenNote(noteId);

  onPageBlocksRemoved = (removal: PageRemoval) =>
    this.uiRef.current.onPageBlocksRemoved(removal);

  onSelectionToolbarChange = (change: BlockToolbarChange) =>
    this.uiRef.current.onSelectionToolbarChange(change);

  onLinkFieldChange = (change: BlockLinkFieldChange) =>
    this.uiRef.current.onLinkFieldChange(change);

  onFindChange = (summary: FindSummary | null) =>
    this.uiRef.current.onFindChange(summary);

  onBlockHandleChange = (change: BlockHandleChange) =>
    this.uiRef.current.onBlockHandleChange(change);

  onBlockMenuRequest = (unitPosition: number) =>
    this.uiRef.current.onBlockMenuRequest(unitPosition);

  onTableMenuRequest = (request: TableMenuRequest | null) =>
    this.uiRef.current.onTableMenuRequest(request);
}

function blockHandleLabels(
  labels: BlockMenuLabels,
  isMac: boolean
): BlockHandleLabels {
  return {
    add: labels.add,
    addTitle: labels.addTitle(isMac),
    handle: labels.handle,
    handleTitle: labels.handleTitle(formatShortcutKey(BLOCK_MENU_KEY, isMac))
  };
}

/** Puts the focus back in the editor when closing a menu left it nowhere. */
function restoreEditorFocus(view: EditorView, handleHost: HTMLElement | null) {
  const active = document.activeElement;
  if (
    !view.isDestroyed &&
    (active === null ||
      active === document.body ||
      Boolean(handleHost?.contains(active)))
  ) {
    view.focus();
  }
}

/** The scroller around the editor, and where its text was, before find opens or closes. */
interface TextPosition {
  scroller: HTMLElement;
  textTop: number;
}

function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (
    let current = element.parentElement;
    current;
    current = current.parentElement
  ) {
    const { overflowY } = getComputedStyle(current);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return current;
    }
  }
  return null;
}

/**
 * Where the text is when the editor's top is scrolled out of view: the
 * sticky find bar then overlays the text instead of pushing it down (Live's
 * `keepTextInPlace`). `null` at the top of the note.
 */
function textPositionOf(editorElement: HTMLElement): TextPosition | null {
  const scroller = scrollParentOf(editorElement);
  if (
    !scroller ||
    editorElement.getBoundingClientRect().top >=
      scroller.getBoundingClientRect().top
  ) {
    return null;
  }
  return { scroller, textTop: editorElement.getBoundingClientRect().top };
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
  const editorRef = useRef<Editor | null>(null);
  /**
   * False once the component unmounted. Tiptap destroys the editor a moment
   * later, so `isDestroyed` alone does not say the note was left.
   */
  const isMountedRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  /** Find was opened before its field rendered: focus it once it mounts. */
  const isFindFocusPendingRef = useRef(false);
  /** Text position to restore after the find bar appears or goes away. */
  const textPositionRef = useRef<TextPosition | null>(null);
  const [toolbar, setToolbar] = useState<{
    host: HTMLElement;
    formats: NonNullable<BlockToolbarChange['formats']>;
    isInlineOnly: boolean;
  } | null>(null);
  const [linkField, setLinkField] = useState<{
    host: HTMLElement;
    href: string;
  } | null>(null);
  const [findSummary, setFindSummary] = useState<FindSummary | null>(null);
  /** The block handle's host while it shows a block. */
  const [handleHost, setHandleHost] = useState<HTMLElement | null>(null);
  /** The block whose menu is open. */
  const [menuBlock, setMenuBlock] = useState<number | null>(null);
  /** The table row or column whose menu is open. */
  const [tableMenu, setTableMenu] = useState<TableMenuRequest | null>(null);
  /**
   * Bumped after a switch flipped in an open menu: the editor does not
   * re-render on transactions, so the menu reads the new state this way.
   */
  const [, setMenuRevision] = useState(0);
  const handleAnchorRef = useRef<HTMLDivElement>(null);
  const uiRef = useRef<BlockEditorUi>({
    onRequestImage: () => fileInputRef.current?.click(),
    onRequestDatabase: () => {
      propsRef.current
        .onCreateDatabase()
        .then(databaseId => {
          const current = editorRef.current;
          if (current && !current.isDestroyed) {
            current.view.dispatch(
              insertBlocksAtCaret(current.state, buildDatabaseBlock(databaseId))
            );
          }
        })
        // The workspace reports the failure; nothing is inserted.
        .catch(() => undefined);
    },
    onRequestMeeting: () => {
      propsRef.current
        .onCreateMeeting()
        .then(meetingId => {
          const current = editorRef.current;
          if (!isMountedRef.current || !current || current.isDestroyed) {
            propsRef.current.onMeetingNotInserted(meetingId);
            return;
          }
          current.view.dispatch(
            insertBlocksAtCaret(current.state, meetingMarker(meetingId))
          );
        })
        // The workspace reports the failure; nothing is inserted.
        .catch(() => undefined);
    },
    onRequestPage: () => {
      const create = propsRef.current.onCreatePage;
      if (!create) {
        return;
      }
      create()
        .then(noteId => {
          const current = editorRef.current;
          if (!current || current.isDestroyed) {
            return;
          }
          current.view.dispatch(
            insertBlocksAtCaret(current.state, pageMarker(noteId))
          );
          propsRef.current.onPageCreated?.(noteId);
        })
        // The workspace reports the failure; nothing is inserted.
        .catch(() => undefined);
    },
    onPageBlocksRemoved: ({ noteIds, transaction }) => {
      const apply = () => {
        const current = editorRef.current;
        if (
          !current ||
          current.isDestroyed ||
          !current.state.doc.eq(transaction.before)
        ) {
          return false;
        }
        current.view.dispatch(confirmPageRemoval(transaction));
        return true;
      };
      const confirm = propsRef.current.onPageBlocksRemoved;
      if (confirm) {
        confirm({ noteIds, apply });
      } else {
        apply();
      }
    },
    onSelectionToolbarChange: ({ host, formats, isInlineOnly }) =>
      setToolbar(current => {
        if (formats) {
          return { host, formats, isInlineOnly };
        }
        return current?.host === host ? null : current;
      }),
    onLinkFieldChange: ({ host, href }) =>
      setLinkField(href === null ? null : { host, href }),
    onFindChange: summary => {
      const element = contentRef.current;
      setFindSummary(current => {
        if ((current === null) !== (summary === null) && element) {
          textPositionRef.current = textPositionOf(element);
        }
        return summary;
      });
    },
    onBlockHandleChange: ({ host, unitPosition }) => {
      setHandleHost(unitPosition === null ? null : host);
      if (unitPosition === null) {
        setMenuBlock(null);
      }
    },
    onBlockMenuRequest: unitPosition => {
      const current = editorRef.current;
      if (!current || current.isDestroyed) {
        return;
      }
      showBlockHandleAt(current.view, unitPosition);
      selectBlockForMenu(current.view, unitPosition);
      setMenuBlock(unitPosition);
    },
    onTableMenuRequest: request => {
      setTableMenu(request);
      if (request === null) {
        editorRef.current?.view.focus();
      }
    }
  });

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
        runtime: new PropsRuntime(propsRef, uiRef),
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
          spellcheck: 'true',
          autocapitalize: 'sentences'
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
          // Text is pasted by the `MarkdownPaste` extension.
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

  editorRef.current = editor;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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

  // The find field mounts a render after find opens; focus it then.
  useEffect(() => {
    const input = findInputRef.current;
    if (isFindFocusPendingRef.current && input) {
      isFindFocusPendingRef.current = false;
      input.focus();
      input.select();
    }
  });

  // Opening or closing the bar never moves the text on screen when scrolled.
  const isFindOpen = findSummary !== null;
  useLayoutEffect(() => {
    const position = textPositionRef.current;
    textPositionRef.current = null;
    const element = contentRef.current;
    if (position && element) {
      position.scroller.scrollTop +=
        element.getBoundingClientRect().top - position.textTop;
    }
  }, [isFindOpen]);

  useImperativeHandle(handleRef, () => ({
    ...blockEditorHandle(editor, selectionRef),
    openFind: () => {
      if (!openFindInBlocks(editor.view)) {
        return false;
      }
      const input = findInputRef.current;
      if (input) {
        input.focus();
        input.select();
      } else {
        isFindFocusPendingRef.current = true;
      }
      return true;
    }
  }));

  function handleFindStep(direction: FindDirection) {
    stepFind(editor.view, direction);
  }

  /** Escape or close: the editor gets focus back with the active match selected. */
  function handleFindClose() {
    closeFindInBlocks(editor.view);
    editor.view.focus();
  }

  function handleToolbarAction(id: string) {
    const color = highlightColorOfAction(id);
    const textColor = textColorOfAction(id);
    const actions: Record<string, () => unknown> = {
      [HIGHLIGHT_REMOVE_ID]: () => removeHighlightFormat(editor),
      [TEXT_COLOR_REMOVE_ID]: () => removeTextColorFormat(editor),
      bold: () => toggleInlineFormat(editor, INLINE_FORMATS.bold),
      italic: () => toggleInlineFormat(editor, INLINE_FORMATS.italic),
      strike: () => toggleInlineFormat(editor, INLINE_FORMATS.strike),
      underline: () => toggleInlineFormat(editor, INLINE_FORMATS.underline),
      code: () => toggleInlineFormat(editor, INLINE_FORMATS.code),
      link: () =>
        startLinkEdit(
          editor,
          propsRef.current.labels.formatting.linkUrlPlaceholder
        ),
      heading1: () => toggleHeadingFormat(editor, 1),
      heading2: () => toggleHeadingFormat(editor, 2),
      heading3: () => toggleHeadingFormat(editor, 3),
      quote: () => toggleBlockquoteFormat(editor),
      bulletList: () => toggleListFormat(editor, LIST_KINDS.bullet),
      taskList: () => toggleListFormat(editor, LIST_KINDS.task)
    };
    const action = color
      ? () => toggleHighlightFormat(editor, color)
      : textColor
        ? () => toggleTextColorFormat(editor, textColor)
        : actions[id];
    if (!action) {
      return;
    }
    const hadToolbarFocus = Boolean(
      toolbar?.host.contains(document.activeElement)
    );
    action();
    if (hadToolbarFocus && id !== 'link') {
      editor.view.focus();
    }
  }

  /** Closes the block menu; the editor gets the focus back unless it went elsewhere. */
  function closeBlockMenu() {
    setMenuBlock(null);
    const { view } = editor;
    if (selectedBlock(view.state) !== null) {
      selectBlockForMenu(view, null);
    }
    const host = handleHost;
    setTimeout(() => restoreEditorFocus(view, host), 0);
  }

  function handleHandleClick() {
    const { view } = editor;
    if (consumeBlockDrag(view)) {
      return;
    }
    if (menuBlock !== null) {
      closeBlockMenu();
      return;
    }
    const position = blockHandleUnit(view);
    if (position !== null) {
      uiRef.current.onBlockMenuRequest(position);
    }
  }

  function handleHandleContextMenu() {
    const position = blockHandleUnit(editor.view);
    if (menuBlock === null && position !== null) {
      uiRef.current.onBlockMenuRequest(position);
    }
  }

  /** "+": an empty block below (above with Option/Alt) and the `/` menu on it. */
  function handleAddBlock(isAbove: boolean) {
    const { view } = editor;
    const position = blockHandleUnit(view);
    if (menuBlock !== null) {
      closeBlockMenu();
    }
    if (position === null) {
      return;
    }
    const inserted = insertBlockNextTo(
      view.state,
      position,
      isAbove ? INSERT_SIDES.above : INSERT_SIDES.below
    );
    if (!inserted) {
      return;
    }
    const { transaction, lineStart } = inserted;
    view.dispatch(
      lineStart === null
        ? transaction
        : openSlashMenuOnLine(transaction, lineStart)
    );
    view.focus();
  }

  /** Flips a table's header row or column (a switch: its menu stays open). */
  function toggleTableHeader(position: number, header: TableHeader) {
    const { view } = editor;
    const table = tableNodeAt(view.state.doc, position);
    const transaction = table
      ? setTableHeaderTransaction(
          view.state,
          position,
          header,
          !isTableHeaderOn(table, header)
        )
      : null;
    if (transaction) {
      // The table's attributes change in place: it stays the selected block
      // while its block menu is open.
      view.dispatch(
        selectedBlock(view.state) === position
          ? keepBlockSelected(transaction, position)
          : transaction
      );
    }
    setMenuRevision(revision => revision + 1);
  }

  /**
   * "Turn into database": the database is created from the table, then the
   * table block (wherever it is by then) becomes its embed block.
   */
  function handleTurnIntoDatabase(position: number) {
    const create = propsRef.current.onCreateDatabaseFromTable;
    const table = tableNodeAt(editor.state.doc, position);
    if (!create || !table) {
      return;
    }
    const source = tableDatabaseSource(
      table,
      propsRef.current.labels.formatting.tableHeader
    );
    create(source)
      .then(databaseId => {
        const current = editorRef.current;
        if (!current || current.isDestroyed) {
          return;
        }
        const fence = buildDatabaseBlock(databaseId);
        const at = positionOfNode(current.state.doc, table);
        const transaction =
          at === null
            ? insertBlocksAtCaret(current.state, fence)
            : replaceTableWithDatabaseTransaction(current.state, at, fence);
        if (transaction) {
          current.view.dispatch(transaction);
          current.view.focus();
        }
      })
      // The workspace reports the failure; the table stays.
      .catch(() => undefined);
  }

  function handleBlockMenuAction(position: number, action: BlockMenuAction) {
    const { view } = editor;
    const { state } = view;
    switch (action.type) {
      case BLOCK_MENU_ACTIONS.toggleHeaderRow:
        toggleTableHeader(position, TABLE_HEADERS.row);
        return;
      case BLOCK_MENU_ACTIONS.toggleHeaderColumn:
        toggleTableHeader(position, TABLE_HEADERS.column);
        return;
      case BLOCK_MENU_ACTIONS.turnIntoDatabase:
        handleTurnIntoDatabase(position);
        break;
      case BLOCK_MENU_ACTIONS.fitToWidth:
        fitTableToWidth(view, position);
        break;
      case BLOCK_MENU_ACTIONS.turnInto:
        turnUnitInto(editor, position, action.kind);
        break;
      case BLOCK_MENU_ACTIONS.duplicate:
      case BLOCK_MENU_ACTIONS.moveUp:
      case BLOCK_MENU_ACTIONS.moveDown:
      case BLOCK_MENU_ACTIONS.delete:
      case BLOCK_MENU_ACTIONS.deleteColumns: {
        const layout = layoutPositionOf(state.doc, position);
        const transaction =
          action.type === BLOCK_MENU_ACTIONS.duplicate
            ? duplicateUnitTransaction(state, position)
            : action.type === BLOCK_MENU_ACTIONS.delete
              ? deleteUnitTransaction(state, position)
              : action.type === BLOCK_MENU_ACTIONS.deleteColumns
                ? layout === null
                  ? null
                  : deleteUnitTransaction(state, layout)
                : moveUnitStepTransaction(
                    state,
                    position,
                    action.type === BLOCK_MENU_ACTIONS.moveUp ? -1 : 1
                  );
        if (transaction) {
          view.dispatch(transaction);
        }
        break;
      }
    }
    view.focus();
  }

  function blockMenuOf(position: number) {
    const unit = blockUnitAt(editor.state.doc, position);
    if (!unit) {
      return [];
    }
    const table = tableNodeAt(editor.state.doc, position);
    const entries = blockMenuEntries(
      {
        choices: turnIntoChoices(editor.state.doc, position),
        canMoveUp: unit.index > 0,
        canMoveDown: unit.index < unit.parent.childCount - 1,
        isInColumns: isInColumn(unit),
        table: table
          ? {
              headerRow: isTableHeaderOn(table, TABLE_HEADERS.row),
              headerColumn: isTableHeaderOn(table, TABLE_HEADERS.column)
            }
          : null
      },
      props.labels.formatting.blockMenu,
      isApplePlatform(),
      action => handleBlockMenuAction(position, action)
    );
    return props.onCreateDatabaseFromTable
      ? entries
      : entries.filter(
          entry => entry.id !== BLOCK_MENU_ACTIONS.turnIntoDatabase
        );
  }

  /** Closes the row / column menu; the editor gets the focus back unless it went elsewhere. */
  function closeTableMenuPanel() {
    const anchor = tableMenu?.anchor ?? null;
    setTableMenu(null);
    const { view } = editor;
    closeTableMenu(view);
    setTimeout(() => restoreEditorFocus(view, anchor), 0);
  }

  function handleTableMenuAction(
    request: TableMenuRequest,
    action: TableMenuAction
  ) {
    const { view } = editor;
    const { state } = view;
    const { tablePosition: position, index } = request;
    const isRow = request.axis === TABLE_AXES.row;
    if (action.type === TABLE_MENU_ACTIONS.toggleHeader) {
      toggleTableHeader(
        position,
        isRow ? TABLE_HEADERS.row : TABLE_HEADERS.column
      );
      return;
    }
    let transaction = null;
    switch (action.type) {
      case TABLE_MENU_ACTIONS.tint:
        transaction = isRow
          ? setTableRowTintTransaction(state, position, index, action.tint)
          : setTableColumnTintTransaction(state, position, index, action.tint);
        break;
      case TABLE_MENU_ACTIONS.insert:
        transaction = isRow
          ? insertTableRowTransaction(state, position, index, action.side)
          : insertTableColumnTransaction(state, position, index, action.side);
        break;
      case TABLE_MENU_ACTIONS.duplicate:
        transaction = isRow
          ? duplicateTableRowTransaction(state, position, index)
          : duplicateTableColumnTransaction(state, position, index);
        break;
      case TABLE_MENU_ACTIONS.clear:
        transaction = isRow
          ? clearTableRowTransaction(state, position, index)
          : clearTableColumnTransaction(state, position, index);
        break;
      case TABLE_MENU_ACTIONS.delete:
        transaction = isRow
          ? deleteTableRowTransaction(state, position, index)
          : deleteTableColumnTransaction(state, position, index);
        break;
    }
    if (transaction) {
      view.dispatch(transaction);
    }
    view.focus();
  }

  function tableMenuOf(request: TableMenuRequest) {
    const table = tableNodeAt(editor.state.doc, request.tablePosition);
    if (!table) {
      return [];
    }
    const isRow = request.axis === TABLE_AXES.row;
    const columns = table.firstChild?.childCount ?? 0;
    const tint: unknown = isRow
      ? table.maybeChild(request.index)?.attrs.tint
      : tableColumnTints(table, columns)[request.index];
    return tableMenuEntries(
      {
        axis: request.axis,
        isHeaderOn: isTableHeaderOn(
          table,
          isRow ? TABLE_HEADERS.row : TABLE_HEADERS.column
        ),
        tint: isTableTint(tint) ? tint : null
      },
      props.labels.formatting.tableMenu,
      action => handleTableMenuAction(request, action)
    );
  }

  function handleImageInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) {
      return;
    }
    const selection = handedSelection(editor.view);
    selectionRef.current = selection;
    propsRef.current.onImageFiles(files, {
      start: selection.start,
      end: selection.end
    });
  }

  const { labels } = props;
  const formattingLabels = labels.formatting;
  const isMac = isApplePlatform();
  return (
    <div className="block-editor">
      {findSummary ? (
        <div className="block-editor__find">
          <FindBar
            query={findSummary.query}
            matchCount={findSummary.matchCount}
            activeIndex={findSummary.activeIndex}
            labels={labels.find}
            inputRef={findInputRef}
            onQueryChange={query => setFindQuery(editor.view, query)}
            onNext={() => handleFindStep(FIND_DIRECTIONS.next)}
            onPrevious={() => handleFindStep(FIND_DIRECTIONS.previous)}
            onClose={handleFindClose}
          />
        </div>
      ) : null}
      <div ref={contentRef} className="block-editor__body">
        <EditorContent editor={editor} />
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        tabIndex={-1}
        onChange={handleImageInput}
      />
      {toolbar
        ? createPortal(
            <SelectionToolbar
              label={formattingLabels.toolbarLabel}
              groups={selectionToolbarGroups(
                toolbar.formats,
                formattingLabels,
                isApplePlatform(),
                toolbar.isInlineOnly
              )}
              tooltip={formattingLabels.withShortcut}
              onAction={handleToolbarAction}
              onEscape={() => editor.view.focus()}
              onFocusChange={isFocused =>
                setToolbarFocus(editor.view, isFocused)
              }
            />,
            toolbar.host
          )
        : null}
      {handleHost
        ? createPortal(
            <BlockHandle
              ref={handleAnchorRef}
              labels={blockHandleLabels(formattingLabels.blockMenu, isMac)}
              isMenuOpen={menuBlock !== null}
              menuShortcut={ariaShortcutKey(BLOCK_MENU_KEY, isMac)}
              onAdd={handleAddBlock}
              onHandlePointerDown={event => startBlockDrag(editor.view, event)}
              onHandleClick={handleHandleClick}
              onHandleContextMenu={handleHandleContextMenu}
            />,
            handleHost
          )
        : null}
      {handleHost && menuBlock !== null ? (
        <MenuPopover
          triggerLabel={formattingLabels.blockMenu.menu}
          entries={blockMenuOf(menuBlock)}
          panelClassName={BLOCK_MENU_CLASS}
          showTrigger={false}
          anchorRef={handleAnchorRef}
          isOpen
          search={formattingLabels.menuSearch}
          onOpenChange={isOpen => {
            if (!isOpen) {
              closeBlockMenu();
            }
          }}
        />
      ) : null}
      {tableMenu ? (
        <MenuPopover
          key={`${tableMenu.axis}:${tableMenu.tablePosition}:${tableMenu.index}`}
          triggerLabel={
            tableMenu.axis === TABLE_AXES.row
              ? formattingLabels.tableMenu.rowMenu
              : formattingLabels.tableMenu.columnMenu
          }
          entries={tableMenuOf(tableMenu)}
          showTrigger={false}
          anchorRef={{ current: tableMenu.anchor }}
          isOpen
          search={formattingLabels.menuSearch}
          onOpenChange={isOpen => {
            if (!isOpen) {
              closeTableMenuPanel();
            }
          }}
        />
      ) : null}
      {linkField
        ? createPortal(
            <LinkUrlField
              initialValue={linkField.href}
              label={formattingLabels.actions.link}
              placeholder={formattingLabels.linkUrlPlaceholder}
              onCommit={(url, shouldReturnFocus) =>
                commitLinkEdit(editor.view, url, shouldReturnFocus)
              }
              onCancel={() => cancelLinkEdit(editor.view)}
            />,
            linkField.host
          )
        : null}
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
          : insertMarkdownBlocks(editor.state, inserted, selection.insertAt);
      editor.view.dispatch(transaction);
      editor.commands.focus();
    },
    // Replaced by the component (it owns the find field).
    openFind: () => false
  };
}
