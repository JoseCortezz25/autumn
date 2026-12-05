import type { FormattingLabels } from '../../editor/formatting-commands';
import type { FormatState } from '../../editor/formatting-transforms';
import type { ImageFrameRuntime } from '../../editor/image-frame';
import type {
  CalloutHeaderHostOptions,
  CodeBlockLabels
} from '../../editor/live-preview-widgets';
import type { DerivedLinkName } from '../../model/link-chip';
import type { LinkPreviewSource } from '../../model/link-preview-cache';
import { NO_LINK_PREVIEWS } from '../../model/link-preview-cache';
import type { LinkResolution } from '../../model/link-resolution';
import type { FindSummary } from '../../editor/find-in-note-extension';
import type { ColumnLabels } from './columns-node';
import type { PageLinkLabels, PageRemoval } from './page-link-node';
import type { TableHandleLabels, TableMenuRequest } from './table-handles';

/** The selection toolbar's host and the formats at the selection (`null`: hidden). */
export interface BlockToolbarChange {
  host: HTMLElement;
  formats: FormatState | null;
  /** Only inline tools apply (a selection in a table cell): no block tools. */
  isInlineOnly: boolean;
}

/** The `⌘K` link field's host and the link being edited (`null`: closed). */
export interface BlockLinkFieldChange {
  host: HTMLElement;
  /** The URL shown in the field when it opens. */
  href: string | null;
}

/**
 * The block handle's host and the block it is shown for (`null`: hidden).
 * The block is a top-level block or a list item (`block-units.ts`).
 */
export interface BlockHandleChange {
  host: HTMLElement;
  unitPosition: number | null;
}

/**
 * What the block editor's rendered nodes (images, wiki-links, callouts, the
 * table of contents, embedded databases) need from the app: copy, URL policy
 * and callbacks. The React molecule passes an object whose getters read its
 * latest props, so the editor never needs to be re-created. Same contract
 * as the CodeMirror Live editor's `LivePreviewRuntime`.
 *
 * Pass a class instance, not a plain object: `Extension.configure` deep
 * merges plain objects (reading each getter once) but keeps instances.
 */
export interface BlockEditorRuntime extends ImageFrameRuntime {
  /** Opens the note a `[[target]]` link points to (creating it when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** Tooltip of a wiki-link chip. */
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
  /**
   * Opens an external URL in the system browser (a link chip's double
   * click, Enter on a selected chip, `⌘`+click).
   */
  onOpenLink: (href: string) => void;
  /** Page titles and favicons of link chips, asked for as chips mount. */
  linkPreviews: LinkPreviewSource;
  /** The name a link chip shows without a page title. */
  linkChipName: (name: DerivedLinkName) => string;
  /** Title shown at the top of a `[TOC]` block. */
  tocTitle: string;
  /** Shown in a `[TOC]` block when the note has no headings. */
  tocEmptyLabel: string;
  /** Mounts a callout header (icon and color menu) into `host`; returns its unmount function. */
  mountCalloutHeader: (
    host: HTMLElement,
    options: CalloutHeaderHostOptions
  ) => () => void;
  /** Tooltip / accessible name of a table column's resize line. */
  tableColumnResizeLabel: string;
  /** Accessible name of the "+" bar under a table that adds a row. */
  tableAddRowLabel: string;
  /** Tooltip of the "+" bar under a table (names the keyboard path too). */
  tableAddRowTitle: string;
  /** Names and tooltips of a table's row and column handles (⋮⋮ pills). */
  tableHandleLabels: TableHandleLabels;
  /**
   * A table's row or column menu is to open, under `request.anchor`;
   * `null`: the open one is to close (a second click on its pill).
   */
  onTableMenuRequest: (request: TableMenuRequest | null) => void;
  /** Mounts the embedded database table into `host`; returns its unmount function. */
  mountDatabaseBlock: (host: HTMLElement, databaseId: string) => () => void;
  /** Mounts a meeting block into `host`; returns its unmount function. */
  mountMeetingBlock: (host: HTMLElement, meetingId: string) => () => void;
  /** Copy of a fenced code block's copy button. */
  codeBlock: CodeBlockLabels;
  /** Copy for inserted Markdown (tables, callouts, links) and the `/` menu. */
  formattingLabels: FormattingLabels;
  /** Accessible names of column layouts and their columns, and the `/` column commands. */
  columnLabels: ColumnLabels;
  /** `/image`: opens the image file picker (files come back as an image paste). */
  onRequestImage: () => void;
  /** `/database`: creates a database for this note and inserts its block. */
  onRequestDatabase: () => void;
  /** `/meeting`: creates a meeting hosted by this note and inserts its block. */
  onRequestMeeting: () => void;
  /** Copy of page blocks and the `/page` command. */
  pageLinkLabels: PageLinkLabels;
  /** `/page`: creates a child page of this note and inserts its block. */
  onRequestPage: () => void;
  /** A click on a page block: opens that page. */
  onOpenPage: (noteId: string) => void;
  /**
   * An edit removed page blocks: it is held back until the app confirms
   * deleting the pages (see `page-link-node.ts`).
   */
  onPageBlocksRemoved: (removal: PageRemoval) => void;
  /** The selection toolbar appeared, changed or went away. */
  onSelectionToolbarChange: (change: BlockToolbarChange) => void;
  /** The `⌘K` link field opened or closed. */
  onLinkFieldChange: (change: BlockLinkFieldChange) => void;
  /** Find in note opened, closed or changed its count (`null`: closed). */
  onFindChange: (summary: FindSummary | null) => void;
  /** The block handle (⋮⋮ and "+") moved to another block or hid. */
  onBlockHandleChange: (change: BlockHandleChange) => void;
  /** `⇧F10` / the menu key: opens the block menu of the block at `unitPosition`. */
  onBlockMenuRequest: (unitPosition: number) => void;
}

const noop = () => undefined;

/**
 * The runtime of an editor with no app around it (tests, the schema used to
 * load Markdown): images are blocked, callbacks do nothing.
 */
export const HEADLESS_BLOCK_EDITOR_RUNTIME: BlockEditorRuntime = {
  resolveImageSource: () => null,
  onOpenImage: noop,
  imageOpenLabel: alt => alt,
  imageOptionsLabel: '',
  onCopyImage: () => Promise.resolve(),
  imageCopyLabels: { copy: '', copied: '', failed: '' },
  blockedImageLabel: alt => alt,
  brokenImageLabel: alt => alt,
  imageResizeLabel: '',
  imageWidthLabel: width => String(width),
  imageSizeToolbarLabel: '',
  imageSizeChoiceLabel: choice => choice,
  imageSizeChoiceTitle: choice => choice,
  onOpenWikilink: noop,
  wikilinkTitle: target => target,
  onOpenLink: noop,
  linkPreviews: NO_LINK_PREVIEWS,
  linkChipName: name =>
    name.detail === null ? name.site : `${name.site} ${name.detail}`,
  tocTitle: '',
  tocEmptyLabel: '',
  mountCalloutHeader: () => noop,
  tableColumnResizeLabel: '',
  tableAddRowLabel: '',
  tableAddRowTitle: '',
  tableHandleLabels: {
    row: '',
    rowTitle: '',
    rowShortcut: '',
    column: '',
    columnTitle: '',
    columnShortcut: ''
  },
  onTableMenuRequest: noop,
  mountDatabaseBlock: () => noop,
  mountMeetingBlock: () => noop,
  codeBlock: {
    copy: '',
    copied: '',
    copyFailed: '',
    copyLabel: language => language,
    languageFallback: ''
  },
  formattingLabels: {
    tableHeader: column => String(column),
    calloutPlaceholder: '',
    linkUrlPlaceholder: '',
    slashCommands: {
      heading1: 'heading1',
      heading2: 'heading2',
      heading3: 'heading3',
      bulletList: 'bulletList',
      orderedList: 'orderedList',
      taskList: 'taskList',
      quote: 'quote',
      codeBlock: 'codeBlock',
      table: 'table',
      divider: 'divider',
      tableOfContents: 'tableOfContents',
      image: 'image',
      wikilink: 'wikilink',
      database: 'database',
      meeting: 'meeting',
      callout: 'callout'
    }
  },
  columnLabels: {
    layout: count => String(count),
    column: index => String(index),
    emptyColumn: '',
    commands: {
      columns2: 'columns2',
      columns3: 'columns3',
      columns4: 'columns4',
      columns5: 'columns5'
    }
  },
  onRequestImage: noop,
  onRequestDatabase: noop,
  onRequestMeeting: noop,
  pageLinkLabels: {
    command: 'page',
    untitled: '',
    notFound: '',
    open: title => title
  },
  onRequestPage: noop,
  onOpenPage: noop,
  onPageBlocksRemoved: noop,
  onSelectionToolbarChange: noop,
  onLinkFieldChange: noop,
  onFindChange: noop,
  onBlockHandleChange: noop,
  onBlockMenuRequest: noop
};
