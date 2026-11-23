import { isolateHistory } from '@codemirror/commands';
import type { EditorState } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import {
  IMAGE_SIZE_CHOICES,
  activeImageSizeChoice,
  dragImageWidth,
  imageResizeChange,
  presetImageWidth
} from './image-size';
import type { ImageEdge, ImageSizeChoice } from './image-size';
import type { ImageRowEntry, TableData, TocEntry } from './live-preview-plan';
import { collectTocHeadings, taskToggleChange } from './live-preview-plan';
import type { LinkResolution } from '../model/link-resolution';
import { parseCalloutMarker, replaceCalloutMarkerLine } from '../model/callout';
import type { CalloutMarker } from '../model/callout';
import {
  replaceCellText,
  serializeMarkdownTable,
  unescapeTableCell
} from '../model/markdown-table';
import type { MarkdownTable } from '../model/markdown-table';

/** Copy of a fenced code block's copy button (from the notes messages). */
export interface CodeBlockLabels {
  copy: string;
  copied: string;
  copyFailed: string;
  copyLabel: (language: string) => string;
  languageFallback: string;
}

/** Copy and URL policy injected by the React molecule (no IPC here). */
export interface LivePreviewRuntime {
  /** Copy button of fenced code blocks. */
  codeBlock: CodeBlockLabels;
  /** Mounts the database table into `host`; returns its unmount function. */
  mountDatabaseBlock: (
    host: HTMLElement,
    databaseId: string,
    siblingDatabaseIds: readonly string[]
  ) => () => void;
  /** Mounts a callout header (icon and style menu) into `host`; returns its unmount function. */
  mountCalloutHeader: (
    host: HTMLElement,
    options: CalloutHeaderHostOptions
  ) => () => void;
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  /** Opens only an image URL already approved by resolveImageSource. */
  onOpenImage: (src: string, alt: string) => void;
  imageOpenLabel: (alt: string) => string;
  imageOptionsLabel: string;
  /** Copies the image behind a `src` (as written in the note) to the clipboard. */
  onCopyImage: (src: string) => Promise<void>;
  imageCopyLabels: { copy: string; copied: string; failed: string };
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
  listItem: 'list-item',
  /** One image of an image row: an equal share of the row's width. */
  rowItem: 'row-item'
} as const;

export type ImageLayout = (typeof IMAGE_LAYOUTS)[keyof typeof IMAGE_LAYOUTS];

/** How an image row sits in the document: its own block, or in a list item. */
export type ImageRowLayout =
  typeof IMAGE_LAYOUTS.block | typeof IMAGE_LAYOUTS.listItem;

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

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Same strokes as the `copy`, `check` and `close` icons of the Icon atom. */
const COPY_ICON_PATH =
  'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3';
const CHECK_ICON_PATH = 'M5 12l5 5 9-10';
const FAILED_ICON_PATH = 'M6 6l12 12M18 6L6 18';

/** A 14px stroke icon for the image hover actions (decorative). */
function actionIcon(path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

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
      case IMAGE_LAYOUTS.rowItem:
        return 'cm-lp-image cm-lp-image--row-item';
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
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', this.runtime.imageOpenLabel(this.alt));
    image.tabIndex = 0;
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
    const openImage = () => {
      selectionCleanups.get(wrapper)?.();
      selectionCleanups.delete(wrapper);
      image.closest(`.${FRAME_CLASS}`)?.classList.remove(SELECTED_CLASS);
      this.runtime.onOpenImage(resolved, this.alt);
    };
    image.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault();
    });
    image.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      openImage();
    });
    image.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        openImage();
      }
    });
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
   * - an image options button selects it and shows the size presets toolbar;
   *   Escape or a click elsewhere hides it.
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
    const options = document.createElement('button');
    options.type = 'button';
    options.className = 'cm-lp-image-options';
    options.textContent = '⋯';
    options.title = this.runtime.imageOptionsLabel;
    options.setAttribute('aria-label', this.runtime.imageOptionsLabel);
    const copy = this.copyButton();
    const actions = document.createElement('span');
    actions.className = 'cm-lp-image-actions';
    actions.append(copy, options);
    frame.append(...handles, badge, toolbar, actions);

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
      // Inside a widget, posAtDOM is the position of the widget itself.
      const pos = view.posAtDOM(wrapper);
      const near =
        this.anchorOffset === null
          ? pos
          : Math.min(
              Math.max(0, pos + this.anchorOffset),
              view.state.doc.length
            );
      const line = view.state.doc.lineAt(near);
      const change = imageResizeChange(
        line.text,
        line.from,
        this.src,
        width,
        near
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

    options.addEventListener('mousedown', event => {
      event.preventDefault();
    });
    options.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      select();
      if (event.detail === 0) choiceButtons[0]?.focus();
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
  /** Hover action that copies the image; its icon confirms the outcome. */
  private copyButton(): HTMLButtonElement {
    const labels = this.runtime.imageCopyLabels;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-lp-image-copy';
    button.title = labels.copy;
    button.setAttribute('aria-label', labels.copy);
    button.append(actionIcon(COPY_ICON_PATH));
    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    const showOutcome = (isCopied: boolean) => {
      const label = isCopied ? labels.copied : labels.failed;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.dataset.outcome = isCopied ? 'copied' : 'failed';
      button.replaceChildren(
        actionIcon(isCopied ? CHECK_ICON_PATH : FAILED_ICON_PATH)
      );
      if (resetTimer !== null) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetTimer = null;
        button.title = labels.copy;
        button.setAttribute('aria-label', labels.copy);
        delete button.dataset.outcome;
        button.replaceChildren(actionIcon(COPY_ICON_PATH));
      }, COPY_FEEDBACK_MS);
    };
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      // Synchronous call: the clipboard write needs this click's gesture.
      this.runtime.onCopyImage(this.src).then(
        () => showOutcome(true),
        () => showOutcome(false)
      );
    });
    return button;
  }

  ignoreEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest('.cm-lp-image') !== null
    );
  }

  destroy(dom: HTMLElement): void {
    selectionCleanups.get(dom)?.();
    selectionCleanups.delete(dom);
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

interface CellTarget {
  row: number;
  column: number;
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

/** Cell text; row 0 is the header, row n is `rows[n - 1]`. */
function cellValue(table: MarkdownTable, target: CellTarget): string {
  const cells = target.row === 0 ? table.header : table.rows[target.row - 1];
  return cells?.[target.column] ?? '';
}

function focusCell(cell: HTMLElement | undefined): void {
  if (!cell) {
    return;
  }
  cell.focus();
  const selection = window.getSelection();
  if (!selection) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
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
 * A GFM table rendered as an editable grid. Cells are plain text only; a
 * commit (Enter, Tab, blur) regenerates the table source. Typing never
 * touches the document, so the grid is not rebuilt per keystroke.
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
    const model = plainTableOf(this.table);
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-lp-table';
    const table = document.createElement('table');
    const cells: HTMLElement[][] = [];

    const buildRow = (
      values: string[],
      tag: 'th' | 'td',
      rowIndex: number
    ): HTMLElement => {
      const row = document.createElement('tr');
      cells[rowIndex] = values.map((text, column) => {
        const cell = document.createElement(tag);
        cell.textContent = text;
        cell.contentEditable = 'true';
        cell.spellcheck = false;
        const align = this.table.alignments[column] ?? null;
        if (align) {
          cell.classList.add(`cm-lp-align-${align}`);
        }
        row.append(cell);
        return cell;
      });
      return row;
    };

    const head = document.createElement('thead');
    head.append(buildRow(model.header, 'th', 0));
    const body = document.createElement('tbody');
    model.rows.forEach((values, index) => {
      body.append(buildRow(values, 'td', index + 1));
    });
    table.append(head, body);
    wrapper.append(table);

    let writing = false;

    /** Writes the cell when its text changed; true when a transaction ran. */
    const commit = (target: CellTarget, focus: CellTarget | null): boolean => {
      const cell = cells[target.row]?.[target.column];
      if (writing || !cell) {
        return false;
      }
      const text = cell.textContent ?? '';
      if (text === cellValue(model, target)) {
        return false;
      }
      const next = replaceCellText(model, target.row, target.column, text);
      writing = true;
      try {
        return writeTableSource(view, wrapper, this.source, next, focus);
      } finally {
        writing = false;
      }
    };

    /** Commits, then moves focus unless the rebuild already restores it. */
    const finish = (target: CellTarget, focus: CellTarget | null) => {
      if (commit(target, focus)) {
        return;
      }
      if (focus) {
        focusCell(cells[focus.row]?.[focus.column]);
      } else {
        cells[target.row]?.[target.column]?.blur();
      }
    };

    const orderedCells: CellTarget[] = cells.flatMap((row, rowIndex) =>
      row.map((_cell, column) => ({ row: rowIndex, column }))
    );
    const neighbour = (target: CellTarget, backwards: boolean) => {
      const index = orderedCells.findIndex(
        item => item.row === target.row && item.column === target.column
      );
      return orderedCells[index + (backwards ? -1 : 1)] ?? null;
    };

    cells.forEach((row, rowIndex) => {
      row.forEach((cell, column) => {
        const target: CellTarget = { row: rowIndex, column };
        cell.addEventListener('keydown', event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            cell.textContent = cellValue(model, target);
            cell.blur();
            return;
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            const below = cells[rowIndex + 1]?.[column];
            finish(target, below ? { row: rowIndex + 1, column } : null);
            return;
          }
          if (event.key === 'Tab') {
            const next = neighbour(target, event.shiftKey);
            // Past the first or last cell, Tab leaves the table as usual.
            if (!next) {
              return;
            }
            event.preventDefault();
            finish(target, next);
          }
        });
        cell.addEventListener('focusout', () => {
          commit(target, null);
        });
        cell.addEventListener('paste', event => {
          // Plain text only, on one line.
          event.preventDefault();
          const pasted = event.clipboardData?.getData('text/plain') ?? '';
          const text = pasted.replace(/\s*[\r\n]+\s*/g, ' ');
          const selection = window.getSelection();
          if (!selection || selection.rangeCount === 0) {
            return;
          }
          const range = selection.getRangeAt(0);
          range.deleteContents();
          const node = document.createTextNode(text);
          range.insertNode(node);
          range.setStartAfter(node);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        });
      });
    });

    if (pendingTableFocus?.source === this.source) {
      const { row, column } = pendingTableFocus;
      pendingTableFocus = null;
      requestAnimationFrame(() => focusCell(cells[row]?.[column]));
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

/** How long the copy button shows its result. */
const COPY_FEEDBACK_MS = 1500;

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
