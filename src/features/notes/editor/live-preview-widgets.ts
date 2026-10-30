import { isolateHistory } from '@codemirror/commands';
import { EditorView, WidgetType } from '@codemirror/view';
import {
  IMAGE_SIZE_CHOICES,
  activeImageSizeChoice,
  dragImageWidth,
  imageResizeChange,
  presetImageWidth
} from './image-size';
import type { ImageEdge, ImageSizeChoice } from './image-size';
import type { TableData, TocEntry } from './live-preview-plan';
import { collectTocHeadings, taskToggleChange } from './live-preview-plan';
import type { LinkResolution } from '../model/link-resolution';

/** Copy and URL policy injected by the React molecule (no IPC here). */
export interface LivePreviewRuntime {
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  blockedImageLabel: (alt: string) => string;
  brokenImageLabel: (alt: string) => string;
  taskCheckboxLabel: string;
  /** Title shown at the top of a `[TOC]` block. */
  tocTitle: string;
  /** Shown in a `[TOC]` block when the note has no headings. */
  tocEmptyLabel: string;
  /** Tooltip / accessible name of an image's resize handle. */
  imageResizeLabel: string;
  /** Width badge shown while resizing an image. */
  imageWidthLabel: (width: number) => string;
  /** Accessible name of a selected image's size toolbar. */
  imageSizeToolbarLabel: string;
  /** Button text of an image size choice. */
  imageSizeChoiceLabel: (choice: ImageSizeChoice) => string;
  /** Tooltip of an image size choice. */
  imageSizeChoiceTitle: (choice: ImageSizeChoice) => string;
  /** Opens the note a `[[target]]` link points to (creating it when unresolved). */
  onOpenWikilink: (target: string) => void;
  /** Tooltip of a wiki-link chip. */
  wikilinkTitle: (target: string, resolution: LinkResolution) => string;
}

/**
 * Natural sizes of images seen in this session. New image widgets reserve
 * the right aspect ratio from the first frame, so re-creating a widget (or
 * the line around it) never makes the document jump.
 */
const naturalSizes = new Map<string, { width: number; height: number }>();

/** How an image widget sits in the document. */
export const IMAGE_LAYOUTS = {
  /** Its own block (an image-only line, or under a revealed line). */
  block: 'block',
  /** A thumbnail inside running text. */
  inline: 'inline',
  /** Full size in a list item's text column, next to its marker. */
  listItem: 'list-item'
} as const;

export type ImageLayout = (typeof IMAGE_LAYOUTS)[keyof typeof IMAGE_LAYOUTS];

/** Pointer travel (px) before a press on a resize handle becomes a drag. */
const DRAG_THRESHOLD_PX = 3;

/** Unsized block images are capped to this height (see the CSS). */
const MAX_UNSIZED_BLOCK_HEIGHT = 480;

/** Vertical padding of a block image wrapper (see the CSS). */
const BLOCK_PADDING_PX = 16;

/** Every resize handle (side bars and corner dot) carries this class. */
const RESIZE_HANDLE_CLASS = 'cm-lp-image-resize';
const FRAME_CLASS = 'cm-lp-image-frame';
const SIZED_CLASS = 'cm-lp-image--sized';
const RESIZING_CLASS = 'cm-lp-image-frame--resizing';
const SELECTED_CLASS = 'cm-lp-image-frame--selected';
const ACTIVE_CHOICE_CLASS = 'cm-lp-image-size--active';

/** Keys that never dismiss a selected image on their own. */
const MODIFIER_KEYS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** Releases the document listeners of a selected image (keyed by widget DOM). */
const selectionCleanups = new WeakMap<HTMLElement, () => void>();

/**
 * An image whose size was just changed while selected: its re-created widget
 * comes back selected, so the toolbar stays open between presets.
 */
let pendingSelection: { view: EditorView; src: string } | null = null;

function imageChip(className: string, text: string): HTMLElement {
  const chip = document.createElement('span');
  chip.className = `cm-lp-image-chip ${className}`;
  chip.textContent = text;
  return chip;
}

/** Width (px) the image may take: the content box of its column. */
function availableWidth(wrapper: HTMLElement): number {
  const host =
    getComputedStyle(wrapper).display === 'block'
      ? wrapper
      : (wrapper.closest<HTMLElement>('.cm-line') ?? wrapper);
  const style = getComputedStyle(host);
  return (
    host.clientWidth -
    (parseFloat(style.paddingLeft) || 0) -
    (parseFloat(style.paddingRight) || 0)
  );
}

/** Width (px) the image content is drawn at (`object-fit` may letterbox). */
function shownWidth(image: HTMLImageElement): number {
  const rect = image.getBoundingClientRect();
  if (image.naturalWidth > 0 && image.naturalHeight > 0) {
    const ratio = image.naturalWidth / image.naturalHeight;
    return Math.min(rect.width, rect.height * ratio);
  }
  return rect.width;
}

export class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
    private readonly width: number | null,
    private readonly layout: ImageLayout,
    /** Hanging indent (0.75em units) of the list item it belongs to. */
    private readonly indent: number,
    private readonly runtime: LivePreviewRuntime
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
      other.indent === this.indent
    );
  }

  get estimatedHeight(): number {
    if (this.layout !== IMAGE_LAYOUTS.block) {
      return -1;
    }
    const resolved = this.runtime.resolveImageSource(this.src);
    const size = resolved ? naturalSizes.get(resolved) : undefined;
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
      case IMAGE_LAYOUTS.block:
        return this.indent > 0
          ? `cm-lp-image cm-lp-image--block cm-lp-image--indented cm-lp-hang-${this.indent}`
          : 'cm-lp-image cm-lp-image--block';
    }
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = this.wrapperClassName();
    const resolved = this.runtime.resolveImageSource(this.src);
    if (!resolved) {
      wrapper.append(
        imageChip(
          'cm-lp-image-chip--blocked',
          this.runtime.blockedImageLabel(this.alt)
        )
      );
      return wrapper;
    }
    const image = document.createElement('img');
    image.alt = this.alt;
    image.decoding = 'async';
    image.draggable = false;
    const known = naturalSizes.get(resolved);
    if (known) {
      image.width = known.width;
      image.height = known.height;
    }
    image.addEventListener('load', () => {
      naturalSizes.set(resolved, {
        width: image.naturalWidth,
        height: image.naturalHeight
      });
    });
    image.addEventListener('error', () => {
      // A resizable image goes away with its frame (handles and toolbar).
      const frame = image.closest(`.${FRAME_CLASS}`);
      (frame ?? image).replaceWith(
        imageChip(
          'cm-lp-image-chip--broken',
          this.runtime.brokenImageLabel(this.alt)
        )
      );
    });
    image.src = resolved;
    if (this.layout === IMAGE_LAYOUTS.inline) {
      wrapper.append(image);
      return wrapper;
    }
    if (this.width !== null) {
      wrapper.classList.add(SIZED_CLASS);
      image.style.width = `${this.width}px`;
    }
    const frame = document.createElement('span');
    frame.className = FRAME_CLASS;
    frame.append(image);
    this.attachControls(view, wrapper, frame, image);
    wrapper.append(frame);
    return wrapper;
  }

  /**
   * Notion-style controls, all writing only the `|N` part of the source:
   * - side bars (and the corner dot) drag the width, one transaction on
   *   release; a double-click on any of them goes back to the natural width;
   * - a click on the image selects it (the caret stays where it was, so the
   *   source is not revealed) and shows the size presets toolbar; Escape or a
   *   click elsewhere hides it; a double-click reveals the source line.
   */
  private attachControls(
    view: EditorView,
    wrapper: HTMLElement,
    frame: HTMLElement,
    image: HTMLImageElement
  ) {
    const handles = [
      this.resizeHandle('cm-lp-image-bar cm-lp-image-bar--left', 'left'),
      this.resizeHandle('cm-lp-image-bar cm-lp-image-bar--right', 'right'),
      this.resizeHandle('cm-lp-image-handle', 'right')
    ];
    const badge = document.createElement('span');
    badge.className = 'cm-lp-image-badge';
    badge.setAttribute('aria-hidden', 'true');
    const toolbar = document.createElement('span');
    toolbar.className = 'cm-lp-image-toolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', this.runtime.imageSizeToolbarLabel);
    const choiceButtons = IMAGE_SIZE_CHOICES.map(choice => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cm-lp-image-size';
      button.dataset.choice = choice;
      button.textContent = this.runtime.imageSizeChoiceLabel(choice);
      button.title = this.runtime.imageSizeChoiceTitle(choice);
      button.setAttribute('aria-pressed', 'false');
      return button;
    });
    toolbar.append(...choiceButtons);
    frame.append(...handles, badge, toolbar);

    const initialWidth = image.style.width;
    const wasSized = wrapper.classList.contains(SIZED_CLASS);
    let drag: {
      pointerId: number;
      handle: HTMLElement;
      edge: ImageEdge;
      startX: number;
      startWidth: number;
      maxWidth: number;
      width: number;
      hasMoved: boolean;
    } | null = null;

    const isSelected = () => frame.classList.contains(SELECTED_CLASS);
    const refreshActiveChoice = () => {
      const active = activeImageSizeChoice(this.width, availableWidth(wrapper));
      for (const button of choiceButtons) {
        const isActive = button.dataset.choice === active;
        button.classList.toggle(ACTIVE_CHOICE_CLASS, isActive);
        button.setAttribute('aria-pressed', String(isActive));
      }
    };
    const deselect = () => {
      frame.classList.remove(SELECTED_CLASS);
      selectionCleanups.get(wrapper)?.();
      selectionCleanups.delete(wrapper);
    };
    const select = () => {
      refreshActiveChoice();
      if (isSelected()) {
        return;
      }
      frame.classList.add(SELECTED_CLASS);
      const doc = frame.ownerDocument;
      const handleOutsidePointer = (event: PointerEvent) => {
        if (!(event.target instanceof Node) || !frame.contains(event.target)) {
          deselect();
        }
      };
      const handleKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          deselect();
          return;
        }
        const isInside =
          event.target instanceof Node && frame.contains(event.target);
        if (!isInside && !MODIFIER_KEYS.has(event.key)) {
          deselect();
        }
      };
      doc.addEventListener('pointerdown', handleOutsidePointer, true);
      doc.addEventListener('keydown', handleKey, true);
      selectionCleanups.set(wrapper, () => {
        doc.removeEventListener('pointerdown', handleOutsidePointer, true);
        doc.removeEventListener('keydown', handleKey, true);
      });
    };

    const restore = () => {
      image.style.width = initialWidth;
      wrapper.classList.toggle(SIZED_CLASS, wasSized);
    };
    const commit = (width: number | null) => {
      const pos = view.posAtDOM(wrapper);
      const line = view.state.doc.lineAt(pos);
      const change = imageResizeChange(
        line.text,
        line.from,
        this.src,
        width,
        pos
      );
      if (!change) {
        restore();
        return;
      }
      pendingSelection = isSelected() ? { view, src: this.src } : null;
      try {
        view.dispatch({
          changes: change,
          annotations: isolateHistory.of('full'),
          userEvent: 'input.resize-image'
        });
      } finally {
        pendingSelection = null;
      }
    };
    const finish = (event: PointerEvent, shouldCommit: boolean) => {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      const { handle, hasMoved, width } = drag;
      drag = null;
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      frame.classList.remove(RESIZING_CLASS);
      if (shouldCommit && hasMoved) {
        commit(width);
      } else {
        restore();
      }
    };

    for (const handle of handles) {
      const edge = handle.dataset.edge === 'left' ? 'left' : 'right';
      handle.addEventListener('pointerdown', event => {
        if (event.button !== 0) {
          return;
        }
        // Keep the caret and selection where they are.
        event.preventDefault();
        event.stopPropagation();
        const startWidth = shownWidth(image);
        drag = {
          pointerId: event.pointerId,
          handle,
          edge,
          startX: event.clientX,
          startWidth,
          maxWidth: availableWidth(wrapper),
          width: startWidth,
          hasMoved: false
        };
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.pointerId) {
          return;
        }
        const delta = event.clientX - drag.startX;
        if (!drag.hasMoved && Math.abs(delta) < DRAG_THRESHOLD_PX) {
          return;
        }
        drag.hasMoved = true;
        drag.width = dragImageWidth(
          drag.edge,
          drag.startWidth,
          delta,
          drag.maxWidth
        );
        frame.classList.add(RESIZING_CLASS);
        wrapper.classList.add(SIZED_CLASS);
        image.style.width = `${drag.width}px`;
        badge.textContent = this.runtime.imageWidthLabel(drag.width);
      });
      handle.addEventListener('pointerup', event => finish(event, true));
      handle.addEventListener('pointercancel', event => finish(event, false));
      handle.addEventListener('lostpointercapture', event =>
        finish(event, false)
      );
      handle.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      handle.addEventListener('dblclick', event => {
        event.preventDefault();
        event.stopPropagation();
        commit(null);
      });
    }

    image.addEventListener('mousedown', event => {
      if (event.button !== 0) {
        return;
      }
      // Select without moving the caret (the source stays hidden).
      event.preventDefault();
      select();
    });
    image.addEventListener('dblclick', event => {
      event.preventDefault();
      deselect();
      const line = view.state.doc.lineAt(view.posAtDOM(wrapper));
      view.dispatch({
        selection: { anchor: line.to },
        userEvent: 'select.pointer'
      });
      view.focus();
    });

    toolbar.addEventListener('mousedown', event => event.preventDefault());
    for (const button of choiceButtons) {
      button.addEventListener('click', event => {
        event.preventDefault();
        const choice = IMAGE_SIZE_CHOICES.find(
          item => item === button.dataset.choice
        );
        if (!choice) {
          return;
        }
        commit(
          choice === 'original'
            ? null
            : presetImageWidth(choice, availableWidth(wrapper))
        );
      });
    }

    if (pendingSelection?.view === view && pendingSelection.src === this.src) {
      pendingSelection = null;
      // Selected again once mounted (the column width needs layout).
      queueMicrotask(() => {
        if (wrapper.isConnected) {
          select();
        }
      });
    }
  }

  private resizeHandle(className: string, edge: ImageEdge): HTMLElement {
    const handle = document.createElement('span');
    handle.className = `${RESIZE_HANDLE_CLASS} ${className}`;
    handle.dataset.edge = edge;
    handle.title = this.runtime.imageResizeLabel;
    handle.setAttribute('aria-label', this.runtime.imageResizeLabel);
    return handle;
  }

  /** The image controls are ours; everything else behaves as before. */
  ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest(`.${FRAME_CLASS}`) !== null
    );
  }

  destroy(dom: HTMLElement): void {
    selectionCleanups.get(dom)?.();
    selectionCleanups.delete(dom);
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

export class TableWidget extends WidgetType {
  private readonly signature: string;

  constructor(private readonly table: TableData) {
    super();
    this.signature = JSON.stringify(table);
  }

  eq(other: TableWidget): boolean {
    return other.signature === this.signature;
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-lp-table';
    const table = document.createElement('table');
    const alignOf = (index: number) => this.table.alignments[index] ?? null;
    const fillRow = (cells: string[], tag: 'th' | 'td') => {
      const row = document.createElement('tr');
      cells.forEach((text, index) => {
        const cell = document.createElement(tag);
        // Text only: cell Markdown/HTML is never interpreted as markup.
        cell.textContent = text;
        const align = alignOf(index);
        if (align) {
          cell.classList.add(`cm-lp-align-${align}`);
        }
        row.append(cell);
      });
      return row;
    };
    const head = document.createElement('thead');
    head.append(fillRow(this.table.header, 'th'));
    const body = document.createElement('tbody');
    for (const cells of this.table.rows) {
      body.append(fillRow(cells, 'td'));
    }
    table.append(head, body);
    wrapper.append(table);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return false;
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
    // The outer box pads the card vertically (block widgets avoid margins,
    // which CodeMirror's height measurement does not see).
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-lp-toc';
    const card = document.createElement('nav');
    card.className = 'cm-lp-toc-card';
    card.setAttribute('aria-label', this.title);
    wrapper.append(card);
    const title = document.createElement('div');
    title.className = 'cm-lp-toc-title';
    title.textContent = this.title;
    card.append(title);
    if (this.entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'cm-lp-toc-empty';
      empty.textContent = this.emptyLabel;
      card.append(empty);
      return wrapper;
    }
    const list = document.createElement('ul');
    list.className = 'cm-lp-toc-list';
    this.entries.forEach((entry, index) => {
      const item = document.createElement('li');
      item.className = `cm-lp-toc-item cm-lp-toc-depth-${Math.min(entry.depth, 5)}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cm-lp-toc-entry';
      const number = document.createElement('span');
      number.className = 'cm-lp-toc-number';
      number.textContent = entry.number;
      const text = document.createElement('span');
      text.className = 'cm-lp-toc-text';
      // Text only: heading Markdown/HTML is never interpreted as markup.
      text.textContent = entry.text;
      button.append(number, text);
      button.addEventListener('mousedown', event => {
        if (event.button === 0) {
          event.preventDefault();
        }
      });
      button.addEventListener('click', event => {
        event.preventDefault();
        jumpToHeading(view, index);
      });
      item.append(button);
      list.append(item);
    });
    card.append(list);
    return wrapper;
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
