import { isolateHistory } from '@codemirror/commands';
import type { EditorState } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { imageResizeChange } from './image-size';
import {
  COPY_FEEDBACK_MS,
  createImageElement,
  knownImageSize,
  releaseImageElement
} from './image-frame';
import type { ImageFrameRuntime } from './image-frame';
import type { ImageRowEntry, TableData, TocEntry } from './live-preview-plan';
import { collectTocHeadings, taskToggleChange } from './live-preview-plan';
import type { LinkResolution } from '../model/link-resolution';
import { parseCalloutMarker, replaceCalloutMarkerLine } from '../model/callout';
import type { CalloutMarker } from '../model/callout';
import {
  serializeMarkdownTable,
  unescapeTableCell
} from '../model/markdown-table';
import type { MarkdownTable } from '../model/markdown-table';
import { createTableGrid, focusTableCell } from './table-grid';
import { createTableOfContentsCard } from './toc-card';
import type { CellTarget } from './table-grid';

/** Copy of a fenced code block's copy button (from the notes messages). */
export interface CodeBlockLabels {
  copy: string;
  copied: string;
  copyFailed: string;
  copyLabel: (language: string) => string;
  languageFallback: string;
}

/** Copy and URL policy injected by the React molecule (no IPC here). */
export interface LivePreviewRuntime extends ImageFrameRuntime {
  /** Copy button of fenced code blocks. */
  codeBlock: CodeBlockLabels;
  /** Mounts the database table into `host`; returns its unmount function. */
  mountDatabaseBlock: (
    host: HTMLElement,
    databaseId: string,
    siblingDatabaseIds: readonly string[]
  ) => () => void;
  /** Mounts a meeting block into `host`; returns its unmount function. */
  mountMeetingBlock: (host: HTMLElement, meetingId: string) => () => void;
  /** Mounts a callout header (icon and style menu) into `host`; returns its unmount function. */
  mountCalloutHeader: (
    host: HTMLElement,
    options: CalloutHeaderHostOptions
  ) => () => void;
  taskCheckboxLabel: string;
  /** Title shown at the top of a `[TOC]` block. */
  tocTitle: string;
  /** Shown in a `[TOC]` block when the note has no headings. */
  tocEmptyLabel: string;
  /** Opens the note a `[[target]]` link points to (creating it when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** Tooltip of a wiki-link chip. */
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
}

/** How an image widget sits in the document. */
export const IMAGE_LAYOUTS = {
  /** Its own block (an image-only line, or under a revealed line). */
  block: 'block',
  /** A thumbnail inside running text. */
  inline: 'inline',
  /** Full size in a list item's text column, next to its marker. */
  listItem: 'list-item',
  /** One image of an image row: an equal share of the row's width. */
  rowItem: 'row-item'
} as const;

export type ImageLayout = (typeof IMAGE_LAYOUTS)[keyof typeof IMAGE_LAYOUTS];

/** How an image row sits in the document: its own block, or in a list item. */
export type ImageRowLayout =
  typeof IMAGE_LAYOUTS.block | typeof IMAGE_LAYOUTS.listItem;

/** Unsized block images are capped to this height (see the CSS). */
const MAX_UNSIZED_BLOCK_HEIGHT = 480;

/** Vertical padding of a block image wrapper (see the CSS). */
const BLOCK_PADDING_PX = 16;

/**
 * An image whose size was just changed while selected: its re-created widget
 * comes back selected, so the toolbar stays open between presets.
 */
let pendingSelection: { view: EditorView; src: string } | null = null;

export class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly width: number | null,
    private readonly layout: ImageLayout,
    /** Hanging indent (0.75em units) of the list item it belongs to. */
    private readonly indent: number,
    private readonly runtime: LivePreviewRuntime,
    /**
     * Offset of its `![alt](src)` from the position of the widget holding
     * it (images of a row), so a resize edits exactly this image. `null`
     * looks the image up by `src` around the widget instead.
     */
    private readonly anchorOffset: number | null = null
  ) {
    super();
  }

  /** Same image and size → keep the existing DOM (no reload, no flicker). */
  eq(other: ImageWidget): boolean {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.layout === this.layout &&
      other.indent === this.indent &&
      other.anchorOffset === this.anchorOffset
    );
  }

  get estimatedHeight(): number {
    if (this.layout !== IMAGE_LAYOUTS.block) {
      return -1;
    }
    const resolved = this.runtime.resolveImageSource(this.src);
    const size = resolved ? knownImageSize(resolved) : undefined;
    if (!size || size.width <= 0) {
      return -1;
    }
    const height =
      this.width === null
        ? Math.min(size.height, MAX_UNSIZED_BLOCK_HEIGHT)
        : (this.width * size.height) / size.width;
    return height + BLOCK_PADDING_PX;
  }

  private wrapperClassName(): string {
    switch (this.layout) {
      case IMAGE_LAYOUTS.inline:
        return 'cm-lp-image';
      case IMAGE_LAYOUTS.listItem:
        return 'cm-lp-image cm-lp-image--list';
      case IMAGE_LAYOUTS.rowItem:
        return 'cm-lp-image cm-lp-image--row-item';
      case IMAGE_LAYOUTS.block:
        return this.indent > 0
          ? `cm-lp-image cm-lp-image--block cm-lp-image--indented cm-lp-hang-${this.indent}`
          : 'cm-lp-image cm-lp-image--block';
    }
  }

  toDOM(view: EditorView): HTMLElement {
    const isSelectedOnMount =
      pendingSelection?.view === view && pendingSelection.src === this.src;
    if (isSelectedOnMount) {
      pendingSelection = null;
    }
    let wrapper: HTMLElement | null = null;
    wrapper = createImageElement({
      src: this.src,
      alt: this.alt,
      width: this.width,
      className: this.wrapperClassName(),
      isThumbnail: this.layout === IMAGE_LAYOUTS.inline,
      runtime: this.runtime,
      isSelectedOnMount,
      commitWidth: (width, isSelected) =>
        wrapper !== null && this.commit(view, wrapper, width, isSelected)
    });
    return wrapper;
  }

  /** Writes only the `|N` part of this image's source, as one undo step. */
  private commit(
    view: EditorView,
    wrapper: HTMLElement,
    width: number | null,
    isSelected: boolean
  ): boolean {
    // Inside a widget, posAtDOM is the position of the widget itself.
    const pos = view.posAtDOM(wrapper);
    const near =
      this.anchorOffset === null
        ? pos
        : Math.min(Math.max(0, pos + this.anchorOffset), view.state.doc.length);
    const line = view.state.doc.lineAt(near);
    const change = imageResizeChange(
      line.text,
      line.from,
      this.src,
      width,
      near
    );
    if (!change) {
      return false;
    }
    pendingSelection = isSelected ? { view, src: this.src } : null;
    try {
      view.dispatch({
        changes: change,
        annotations: isolateHistory.of('full'),
        userEvent: 'input.resize-image'
      });
    } finally {
      pendingSelection = null;
    }
    return true;
  }

  /** The image controls are ours; everything else behaves as before. */
  ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest('.cm-lp-image') !== null
    );
  }

  destroy(dom: HTMLElement): void {
    releaseImageElement(dom);
  }
}

/**
 * 2+ images side by side, sharing the row's width. Each one is a full image
 * widget (viewer, copy, resize); a resize rewrites only that image's `|N`,
 * found through its offset from the row's position.
 */
export class ImageRowWidget extends WidgetType {
  private readonly cells: ImageWidget[];

  constructor(
    images: readonly ImageRowEntry[],
    /** Document position of the row widget (its decoration's `from`). */
    anchor: number,
    private readonly layout: ImageRowLayout,
    /** Hanging indent (0.75em units) of the list item it belongs to. */
    private readonly indent: number,
    runtime: LivePreviewRuntime
  ) {
    super();
    this.cells = images.map(
      image =>
        new ImageWidget(
          image.src,
          image.alt,
          image.width,
          IMAGE_LAYOUTS.rowItem,
          0,
          runtime,
          image.from - anchor
        )
    );
  }

  /**
   * Same images at the same offsets → keep the DOM. An image moved inside
   * its line rebuilds the row, so every resize targets the right image.
   */
  eq(other: ImageRowWidget): boolean {
    return (
      other.layout === this.layout &&
      other.indent === this.indent &&
      other.cells.length === this.cells.length &&
      other.cells.every((cell, index) => cell.eq(this.cells[index]))
    );
  }

  private className(): string {
    if (this.layout === IMAGE_LAYOUTS.listItem) {
      return 'cm-lp-image-row cm-lp-image-row--list';
    }
    return this.indent > 0
      ? `cm-lp-image-row cm-lp-image-row--block cm-lp-image-row--indented cm-lp-hang-${this.indent}`
      : 'cm-lp-image-row cm-lp-image-row--block';
  }

  toDOM(view: EditorView): HTMLElement {
    const row = document.createElement('span');
    row.className = this.className();
    row.append(...this.cells.map(cell => cell.toDOM(view)));
    return row;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest('.cm-lp-image-row') !== null
    );
  }

  destroy(dom: HTMLElement): void {
    this.cells.forEach((cell, index) => {
      const wrapper = dom.children.item(index);
      if (wrapper instanceof HTMLElement) {
        cell.destroy(wrapper);
      }
    });
  }
}

export class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly isChecked: boolean,
    private readonly label: string
  ) {
    super();
  }

  eq(other: TaskCheckboxWidget): boolean {
    return other.isChecked === this.isChecked && other.label === this.label;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'cm-lp-task';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = this.isChecked;
    checkbox.tabIndex = -1;
    checkbox.setAttribute('aria-label', this.label);
    // Keep the caret where it is; the click itself toggles the source text.
    checkbox.addEventListener('mousedown', event => event.preventDefault());
    checkbox.addEventListener('click', event => {
      event.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(wrapper));
      const change = taskToggleChange(line.text, line.from);
      if (change) {
        view.dispatch({ changes: change, userEvent: 'input.toggle-task' });
      }
    });
    wrapper.append(checkbox);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const bullet = document.createElement('span');
    bullet.className = 'cm-lp-bullet';
    bullet.setAttribute('aria-hidden', 'true');
    return bullet;
  }
}

export class RuleWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const rule = document.createElement('span');
    rule.className = 'cm-lp-rule';
    rule.setAttribute('role', 'separator');
    return rule;
  }
}

/**
 * Cell focus to restore once a commit rebuilds the table. Keyed by the new
 * source so only the rebuilt widget (not another table) consumes it.
 */
let pendingTableFocus: (CellTarget & { source: string }) | null = null;

function plainTableOf(table: TableData): MarkdownTable {
  return {
    header: table.header.map(unescapeTableCell),
    rows: table.rows.map(cells => cells.map(unescapeTableCell)),
    alignments: table.alignments
  };
}

/**
 * Replaces the table's source lines with `next` as one transaction. The
 * widget's current position is read from the DOM, and the write is skipped
 * when the document no longer holds `source` at that place.
 */
function writeTableSource(
  view: EditorView,
  wrapper: HTMLElement,
  source: string,
  next: MarkdownTable,
  focus: CellTarget | null
): boolean {
  if (!wrapper.isConnected) {
    return false;
  }
  const from = view.posAtDOM(wrapper);
  const to = from + source.length;
  if (view.state.doc.sliceString(from, to) !== source) {
    return false;
  }
  const replacement = serializeMarkdownTable(next);
  if (replacement === source) {
    return false;
  }
  pendingTableFocus = focus ? { ...focus, source: replacement } : null;
  view.dispatch({
    changes: { from, to, insert: replacement },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.table'
  });
  return true;
}

/**
 * A GFM table rendered as an editable grid (`table-grid.ts`). A commit
 * (Enter, Tab, blur) regenerates the table source. Typing never touches the
 * document, so the grid is not rebuilt per keystroke.
 */
export class TableWidget extends WidgetType {
  constructor(
    private readonly table: TableData,
    private readonly source: string
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    let wrapper: HTMLElement | null = null;
    const grid = createTableGrid({
      table: plainTableOf(this.table),
      commit: (next, focus) =>
        wrapper !== null &&
        writeTableSource(view, wrapper, this.source, next, focus)
    });
    wrapper = grid.dom;
    if (pendingTableFocus?.source === this.source) {
      const { row, column } = pendingTableFocus;
      pendingTableFocus = null;
      requestAnimationFrame(() => focusTableCell(grid.cells[row]?.[column]));
    }
    return wrapper;
  }

  /** Events inside the grid belong to the cells, never to the editor. */
  ignoreEvent(): boolean {
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}

/**
 * Rendered `[[target|alias]]`: a link chip (text only, never markup). A plain
 * click opens the target; resolved, ambiguous and unresolved links differ in
 * style only.
 */
export class WikilinkWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly target: string,
    private readonly resolution: LinkResolution,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: WikilinkWidget): boolean {
    return (
      other.label === this.label &&
      other.target === this.target &&
      other.resolution.state === this.resolution.state &&
      other.resolution.matchCount === this.resolution.matchCount
    );
  }

  toDOM(): HTMLElement {
    const chip = document.createElement('span');
    chip.className = `cm-wikilink-chip cm-wikilink-chip--${this.resolution.state}`;
    chip.textContent = this.label;
    chip.title = this.runtime.wikilinkTitle(this.target, this.resolution);
    chip.setAttribute('role', 'link');
    chip.dataset.target = this.target;
    // Keep the caret where it is; the click itself navigates.
    chip.addEventListener('mousedown', event => {
      if (event.button === 0) {
        event.preventDefault();
      }
    });
    chip.addEventListener('click', event => {
      event.preventDefault();
      this.runtime.onOpenWikilink(this.target);
    });
    return chip;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' || event.type === 'click';
  }
}

/**
 * Copy button at the end of a fenced block's opening line. It copies the
 * block body from the document text (never from markup), and shows the
 * result in its own label for a moment. Only the button itself takes events:
 * the rest of the fence row stays editor text.
 */
export class CodeCopyWidget extends WidgetType {
  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly code: string,
    private readonly language: string,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: CodeCopyWidget): boolean {
    return other.code === this.code && other.language === this.language;
  }

  toDOM(): HTMLElement {
    const labels = this.runtime.codeBlock;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-lp-code-copy';
    button.textContent = labels.copy;
    button.setAttribute(
      'aria-label',
      labels.copyLabel(this.language || labels.languageFallback)
    );
    button.setAttribute('aria-live', 'polite');
    button.addEventListener('click', event => {
      event.preventDefault();
      void this.copy(button);
    });
    return button;
  }

  private async copy(button: HTMLButtonElement): Promise<void> {
    const labels = this.runtime.codeBlock;
    let message = labels.copied;
    try {
      await navigator.clipboard.writeText(this.code);
    } catch {
      message = labels.copyFailed;
    }
    this.showFeedback(button, message);
  }

  private showFeedback(button: HTMLButtonElement, message: string): void {
    if (this.feedbackTimer !== null) {
      clearTimeout(this.feedbackTimer);
    }
    button.textContent = message;
    this.feedbackTimer = setTimeout(() => {
      this.feedbackTimer = null;
      button.textContent = this.runtime.codeBlock.copy;
    }, COPY_FEEDBACK_MS);
  }

  destroy(): void {
    if (this.feedbackTimer !== null) {
      clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest('.cm-lp-code-copy') !== null
    );
  }
}

/**
 * Rendered `[TOC]`: one button per ATX heading, nested by level. A click
 * (or Enter/Space on a focused entry) moves the caret to the start of that
 * heading's line and scrolls it to the top. Entries are matched to headings
 * by index at click time, so equal lists keep the same DOM across edits.
 */
export class TableOfContentsWidget extends WidgetType {
  private readonly signature: string;

  constructor(
    private readonly entries: ReadonlyArray<TocEntry>,
    private readonly title: string,
    private readonly emptyLabel: string
  ) {
    super();
    this.signature = JSON.stringify([entries, title, emptyLabel]);
  }

  /** Same headings and copy → keep the existing DOM (no flicker). */
  eq(other: TableOfContentsWidget): boolean {
    return other.signature === this.signature;
  }

  toDOM(view: EditorView): HTMLElement {
    return createTableOfContentsCard(
      this.entries,
      this.title,
      this.emptyLabel,
      index => jumpToHeading(view, index)
    );
  }

  /** The widget handles its own clicks and keys (entries are buttons). */
  ignoreEvent(): boolean {
    return true;
  }
}

function jumpToHeading(view: EditorView, index: number) {
  const heading = collectTocHeadings(view.state)[index];
  if (!heading) {
    return;
  }
  view.dispatch({
    selection: { anchor: heading.from },
    effects: EditorView.scrollIntoView(heading.from, { y: 'start' }),
    userEvent: 'select.toc'
  });
  view.focus();
}

/** What the callout header needs from its editor: the marker and the write-back. */
export interface CalloutHeaderHostOptions {
  marker: CalloutMarker;
  onChange: (marker: CalloutMarker) => void;
  /** Called when the header background is clicked; moves the caret to the body. */
  onActivate?: () => void;
}

/** Unmount functions of the callout headers currently mounted in the editor. */
const calloutUnmounts = new WeakMap<HTMLElement, () => void>();

/**
 * Writes a new marker back. Only the marker line changes; the body lines
 * are never part of the change.
 */
/** The quote prefix a body line of a callout starts with. */
const CALLOUT_BODY_PREFIX = /^[ \t]*>[ \t]?/;

export interface CalloutBodyTarget {
  changes?: { from: number; insert: string };
  selection: { anchor: number };
}

/**
 * Where a click on a callout header puts the caret: the first body line, or a
 * new quoted line when the callout has none because its text was deleted.
 *
 * The marker line itself is never a target once the header stands in for it:
 * the header replaces the source, so a caret there would edit text nobody sees.
 */
export function calloutBodyTarget(
  state: EditorState,
  markerPos: number
): CalloutBodyTarget {
  const line = state.doc.lineAt(markerPos);
  if (line.to < state.doc.length) {
    const next = state.doc.lineAt(line.to + 1);
    const prefix = CALLOUT_BODY_PREFIX.exec(next.text);
    if (prefix !== null) {
      return { selection: { anchor: next.from + prefix[0].length } };
    }
  }
  const insert = '\n> ';
  return {
    changes: { from: line.to, insert },
    selection: { anchor: line.to + insert.length }
  };
}

function commitCalloutMarker(
  view: EditorView,
  host: HTMLElement,
  marker: CalloutMarker
): void {
  const line = view.state.doc.lineAt(view.posAtDOM(host));
  if (parseCalloutMarker(line.text) === null) {
    return;
  }
  view.dispatch({
    changes: {
      from: line.from,
      to: line.to,
      insert: replaceCalloutMarkerLine(line.text, marker)
    },
    userEvent: 'input.format'
  });
}

/**
 * The marker line of a callout in live preview: a React header (icon and
 * style menu) mounted in place of the `[!callout …]` text. Clicks belong to
 * the header, so the editor never reveals the source from it.
 */ export class CalloutHeaderWidget extends WidgetType {
  constructor(
    private readonly marker: CalloutMarker,
    private readonly source: string,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: CalloutHeaderWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-lp-callout-header';
    calloutUnmounts.set(
      host,
      this.runtime.mountCalloutHeader(host, {
        marker: this.marker,
        onChange: marker => commitCalloutMarker(view, host, marker),
        onActivate: () => {
          view.dispatch(calloutBodyTarget(view.state, view.posAtDOM(host)));
          view.focus();
        }
      })
    );
    return host;
  }

  destroy(dom: HTMLElement): void {
    calloutUnmounts.get(dom)?.();
    calloutUnmounts.delete(dom);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** Unmount functions of the database tables currently mounted in the editor. */
const databaseUnmounts = new WeakMap<HTMLElement, () => void>();

/** An embedded database: a React table mounted into the widget's host node. */
export class DatabaseWidget extends WidgetType {
  constructor(
    private readonly databaseId: string,
    private readonly siblingDatabaseIds: readonly string[],
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: DatabaseWidget): boolean {
    return (
      other.databaseId === this.databaseId &&
      other.siblingDatabaseIds.join(',') === this.siblingDatabaseIds.join(',')
    );
  }

  toDOM(): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-lp-database';
    databaseUnmounts.set(
      host,
      this.runtime.mountDatabaseBlock(
        host,
        this.databaseId,
        this.siblingDatabaseIds
      )
    );
    return host;
  }

  destroy(dom: HTMLElement): void {
    databaseUnmounts.get(dom)?.();
    databaseUnmounts.delete(dom);
  }

  /** Clicks and typing belong to the table, not to the editor. */
  ignoreEvent(): boolean {
    return true;
  }
}

/** Unmount functions of the meeting blocks currently mounted in the editor. */
const meetingUnmounts = new WeakMap<HTMLElement, () => void>();

/** A meeting marker line: the meeting's React block mounted into the widget. */
export class MeetingWidget extends WidgetType {
  constructor(
    private readonly meetingId: string,
    private readonly runtime: LivePreviewRuntime
  ) {
    super();
  }

  eq(other: MeetingWidget): boolean {
    return other.meetingId === this.meetingId;
  }

  toDOM(): HTMLElement {
    const host = document.createElement('div');
    host.className = 'cm-lp-meeting';
    meetingUnmounts.set(
      host,
      this.runtime.mountMeetingBlock(host, this.meetingId)
    );
    return host;
  }

  destroy(dom: HTMLElement): void {
    meetingUnmounts.get(dom)?.();
    meetingUnmounts.delete(dom);
  }

  /** Clicks and typing belong to the meeting block, not to the editor. */
  ignoreEvent(): boolean {
    return true;
  }
}
