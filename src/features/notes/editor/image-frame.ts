import {
  IMAGE_SIZE_CHOICES,
  activeImageSizeChoice,
  dragImageWidth,
  presetImageWidth
} from './image-size';
import type { ImageEdge, ImageSizeChoice } from './image-size';

/**
 * The DOM of a rendered note image, shared by the Live editors (the
 * CodeMirror image widget and the block editor's image node): the image or
 * its blocked/broken chip and the Notion-style controls (side bars and
 * corner dot to drag the width; hover actions Open image, which opens the
 * viewer, Copy image and the "⋯" size presets toolbar). A click on a framed
 * image does nothing; a thumbnail (no room for controls) opens the viewer
 * on click, Enter or Space. The editor that hosts it only says how a new
 * width is written (`commitWidth`).
 */

/** Copy, URL policy and labels injected by the editor (no IPC here). */
export interface ImageFrameRuntime {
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
}

export interface ImageElementOptions {
  src: string;
  /** Alt text without the `|N` size part. */
  alt: string;
  /** Width from `![alt|N](src)` in CSS pixels, or `null` (natural). */
  width: number | null;
  /** Class names of the wrapper element (its layout). */
  className: string;
  /** A thumbnail inside running text: no resize controls. */
  isThumbnail: boolean;
  runtime: ImageFrameRuntime;
  /**
   * Writes `width` (`null`: natural width) as one undo step. Returns `false`
   * when nothing was written, so the image goes back to its old width.
   * `isSelected` tells whether the size toolbar was open.
   */
  commitWidth: (width: number | null, isSelected: boolean) => boolean;
  /** Opens the size toolbar once mounted (after a preset re-created it). */
  isSelectedOnMount?: boolean;
  /**
   * The element whose content box is the column the image may fill. By
   * default the wrapper itself when it is a block, else its closest
   * `columnSelector` ancestor.
   */
  columnSelector?: string;
}

/**
 * Natural sizes of images seen in this session. New image elements reserve
 * the right aspect ratio from the first frame, so re-creating one never
 * makes the document jump.
 */
const naturalSizes = new Map<string, { width: number; height: number }>();

/** The natural size of a loaded image URL, if it was seen in this session. */
export function knownImageSize(
  resolved: string
): { width: number; height: number } | undefined {
  return naturalSizes.get(resolved);
}

/** Pointer travel (px) before a press on a resize handle becomes a drag. */
const DRAG_THRESHOLD_PX = 3;

/** How long a copy button shows its result. */
export const COPY_FEEDBACK_MS = 1500;

/** Every resize handle (side bars and corner dot) carries this class. */
const RESIZE_HANDLE_CLASS = 'cm-lp-image-resize';
const FRAME_CLASS = 'cm-lp-image-frame';
export const IMAGE_SIZED_CLASS = 'cm-lp-image--sized';
const RESIZING_CLASS = 'cm-lp-image-frame--resizing';
const SELECTED_CLASS = 'cm-lp-image-frame--selected';
const ACTIVE_CHOICE_CLASS = 'cm-lp-image-size--active';

/** Keys that never dismiss a selected image on their own. */
const MODIFIER_KEYS = new Set(['Shift', 'Meta', 'Control', 'Alt']);

/** Releases the document listeners of a selected image (keyed by wrapper). */
const selectionCleanups = new WeakMap<HTMLElement, () => void>();

const SVG_NS = 'http://www.w3.org/2000/svg';
/**
 * Same strokes as the `expand`, `copy`, `check` and `close` icons of the
 * Icon atom.
 */
const OPEN_ICON_PATH = 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5';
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
function availableWidth(wrapper: HTMLElement, columnSelector: string): number {
  const host =
    getComputedStyle(wrapper).display === 'block'
      ? wrapper
      : (wrapper.closest<HTMLElement>(columnSelector) ?? wrapper);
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

/** The image (or its blocked chip) in a wrapper of `options.className`. */
export function createImageElement(options: ImageElementOptions): HTMLElement {
  const { runtime, src, alt } = options;
  const wrapper = document.createElement('span');
  wrapper.className = options.className;
  const resolved = runtime.resolveImageSource(src);
  if (!resolved) {
    wrapper.append(
      imageChip('cm-lp-image-chip--blocked', runtime.blockedImageLabel(alt))
    );
    return wrapper;
  }
  const image = document.createElement('img');
  image.alt = alt;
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
      imageChip('cm-lp-image-chip--broken', runtime.brokenImageLabel(alt))
    );
  });
  image.src = resolved;
  const openImage = () => {
    selectionCleanups.get(wrapper)?.();
    selectionCleanups.delete(wrapper);
    image.closest(`.${FRAME_CLASS}`)?.classList.remove(SELECTED_CLASS);
    runtime.onOpenImage(resolved, alt);
  };
  // A press never starts a native selection or drag, nor moves the caret.
  image.addEventListener('mousedown', event => {
    if (event.button === 0) event.preventDefault();
  });
  if (options.isThumbnail) {
    // No room for hover actions: the thumbnail itself opens the viewer.
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', runtime.imageOpenLabel(alt));
    image.tabIndex = 0;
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
    wrapper.append(image);
    return wrapper;
  }
  if (options.width !== null) {
    wrapper.classList.add(IMAGE_SIZED_CLASS);
    image.style.width = `${options.width}px`;
  }
  const frame = document.createElement('span');
  frame.className = FRAME_CLASS;
  frame.append(image);
  attachControls(options, wrapper, frame, image, openImage);
  wrapper.append(frame);
  return wrapper;
}

/** Releases the document listeners an image element may still hold. */
export function releaseImageElement(wrapper: HTMLElement): void {
  selectionCleanups.get(wrapper)?.();
  selectionCleanups.delete(wrapper);
}

/**
 * Notion-style controls, all writing only the `|N` part of the source:
 * - side bars (and the corner dot) drag the width, one write on release; a
 *   double-click on any of them goes back to the natural width;
 * - an image options button selects it and shows the size presets toolbar;
 *   Escape or a click elsewhere hides it.
 * The hover actions (Open image, Copy image, "⋯") sit at the top-right.
 */
function attachControls(
  options: ImageElementOptions,
  wrapper: HTMLElement,
  frame: HTMLElement,
  image: HTMLImageElement,
  openImage: () => void
) {
  const { runtime } = options;
  const columnSelector = options.columnSelector ?? '.cm-line';
  const columnWidth = () => availableWidth(wrapper, columnSelector);
  const handles = [
    resizeHandle(runtime, 'cm-lp-image-bar cm-lp-image-bar--left', 'left'),
    resizeHandle(runtime, 'cm-lp-image-bar cm-lp-image-bar--right', 'right'),
    resizeHandle(runtime, 'cm-lp-image-handle', 'right')
  ];
  const badge = document.createElement('span');
  badge.className = 'cm-lp-image-badge';
  badge.setAttribute('aria-hidden', 'true');
  const toolbar = document.createElement('span');
  toolbar.className = 'cm-lp-image-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', runtime.imageSizeToolbarLabel);
  const choiceButtons = IMAGE_SIZE_CHOICES.map(choice => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-lp-image-size';
    button.dataset.choice = choice;
    button.textContent = runtime.imageSizeChoiceLabel(choice);
    button.title = runtime.imageSizeChoiceTitle(choice);
    button.setAttribute('aria-pressed', 'false');
    return button;
  });
  toolbar.append(...choiceButtons);
  const optionsButton = document.createElement('button');
  optionsButton.type = 'button';
  optionsButton.className = 'cm-lp-image-options';
  optionsButton.textContent = '⋯';
  optionsButton.title = runtime.imageOptionsLabel;
  optionsButton.setAttribute('aria-label', runtime.imageOptionsLabel);
  const open = openButton(runtime.imageOpenLabel(options.alt), openImage);
  const copy = copyButton(runtime, options.src);
  const actions = document.createElement('span');
  actions.className = 'cm-lp-image-actions';
  actions.append(open, copy, optionsButton);
  frame.append(...handles, badge, toolbar, actions);

  const initialWidth = image.style.width;
  const wasSized = wrapper.classList.contains(IMAGE_SIZED_CLASS);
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
    const active = activeImageSizeChoice(options.width, columnWidth());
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
    wrapper.classList.toggle(IMAGE_SIZED_CLASS, wasSized);
  };
  const commit = (width: number | null) => {
    if (!options.commitWidth(width, isSelected())) {
      restore();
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
        maxWidth: columnWidth(),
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
      wrapper.classList.add(IMAGE_SIZED_CLASS);
      image.style.width = `${drag.width}px`;
      badge.textContent = runtime.imageWidthLabel(drag.width);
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

  optionsButton.addEventListener('mousedown', event => {
    event.preventDefault();
  });
  optionsButton.addEventListener('click', event => {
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
        choice === 'original' ? null : presetImageWidth(choice, columnWidth())
      );
    });
  }

  if (options.isSelectedOnMount) {
    // Selected again once mounted (the column width needs layout).
    queueMicrotask(() => {
      if (wrapper.isConnected) {
        select();
      }
    });
  }
}

function resizeHandle(
  runtime: ImageFrameRuntime,
  className: string,
  edge: ImageEdge
): HTMLElement {
  const handle = document.createElement('span');
  handle.className = `${RESIZE_HANDLE_CLASS} ${className}`;
  handle.dataset.edge = edge;
  handle.title = runtime.imageResizeLabel;
  handle.setAttribute('aria-label', runtime.imageResizeLabel);
  return handle;
}

/** Hover action that opens the image in the viewer. */
function openButton(label: string, onOpen: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cm-lp-image-open';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(actionIcon(OPEN_ICON_PATH));
  // Keep the caret and selection where they are.
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    onOpen();
  });
  return button;
}

/** Hover action that copies the image; its icon confirms the outcome. */
function copyButton(
  runtime: ImageFrameRuntime,
  src: string
): HTMLButtonElement {
  const labels = runtime.imageCopyLabels;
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
    runtime.onCopyImage(src).then(
      () => showOutcome(true),
      () => showOutcome(false)
    );
  });
  return button;
}
