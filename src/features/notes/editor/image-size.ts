/**
 * Obsidian-compatible image size in the alt text: `![alt|300](src)` shows the
 * image 300px wide (height follows the aspect ratio). `|300x200` is accepted
 * too, but only the width is used so the aspect ratio is always kept.
 */

/** Narrowest width a drag can set, in CSS pixels. */
export const MIN_IMAGE_WIDTH = 80;

/** Widest width read from the source (larger values are not a size). */
const MAX_PARSED_WIDTH = 99_999;

const SIZE_SUFFIX = /\|\s*(\d{1,5})(?:\s*[xX]\s*\d{1,5})?\s*$/;

export interface ImageAlt {
  /** Alt text shown to assistive technology (without the `|N` part). */
  text: string;
  /** Requested width in CSS pixels, or `null` for the natural width. */
  width: number | null;
  /** Offset in the raw alt where the size part starts (its length if none). */
  sizeFrom: number;
}

/** Splits a raw alt (`cat|300`, `cat|300x200`, `cat`) into text and width. */
export function parseImageAlt(rawAlt: string): ImageAlt {
  const match = SIZE_SUFFIX.exec(rawAlt);
  const width = match ? Number(match[1]) : 0;
  if (!match || width <= 0 || width > MAX_PARSED_WIDTH) {
    return { text: rawAlt.trim(), width: null, sizeFrom: rawAlt.length };
  }
  return {
    text: rawAlt.slice(0, match.index).trim(),
    width,
    sizeFrom: match.index
  };
}

/** The `|N` suffix for `width` (empty for the natural width). */
export function formatImageSize(width: number | null): string {
  return width === null ? '' : `|${Math.round(width)}`;
}

/**
 * Width a drag may set: rounded, at least `MIN_IMAGE_WIDTH` and never wider
 * than `maxWidth` (the editor column). A column narrower than the minimum
 * wins, so the image never overflows.
 */
export function clampImageWidth(width: number, maxWidth: number): number {
  const ceiling = Math.max(1, Math.floor(maxWidth));
  const floor = Math.min(MIN_IMAGE_WIDTH, ceiling);
  return Math.min(ceiling, Math.max(floor, Math.round(width)));
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** `![alt](src)` or `![alt](src "title")` on one line. */
const INLINE_IMAGE = /!\[([^\]\n]*)\]\(\s*([^\s)]+)(?:\s+"[^"\n]*")?\s*\)/g;

/**
 * The single change that sets (or, with `null`, removes) the width of the
 * image `src` on a line. Only the `|N` part of the alt is rewritten. When the
 * line holds several images with that `src`, the one closest to `near` (a
 * document position) wins. Returns `null` when nothing would change.
 */
export function imageResizeChange(
  lineText: string,
  lineFrom: number,
  src: string,
  width: number | null,
  near: number = lineFrom
): TextChange | null {
  let best: { altFrom: number; rawAlt: string; distance: number } | null = null;
  for (const match of lineText.matchAll(INLINE_IMAGE)) {
    if (match[2] !== src) {
      continue;
    }
    const start = lineFrom + match.index;
    const end = start + match[0].length;
    const distance = near < start ? start - near : near > end ? near - end : 0;
    if (!best || distance < best.distance) {
      best = { altFrom: start + 2, rawAlt: match[1], distance };
    }
  }
  if (!best) {
    return null;
  }
  const { sizeFrom } = parseImageAlt(best.rawAlt);
  const from = best.altFrom + sizeFrom;
  const to = best.altFrom + best.rawAlt.length;
  const insert = formatImageSize(width);
  if (best.rawAlt.slice(sizeFrom) === insert) {
    return null;
  }
  return { from, to, insert };
}

/**
 * Size presets of the image toolbar, as a share of the editor column. Each
 * one is stored as a plain pixel width (`|N`), so notes stay compatible with
 * Obsidian; `original` removes the width instead.
 */
export const IMAGE_SIZE_PRESETS = {
  small: 0.25,
  medium: 0.5,
  large: 0.75,
  full: 1
} as const;

export type ImageSizePreset = keyof typeof IMAGE_SIZE_PRESETS;

/** Toolbar choices in display order: the presets, then the natural size. */
export const IMAGE_SIZE_CHOICES = [
  'small',
  'medium',
  'large',
  'full',
  'original'
] as const;

export type ImageSizeChoice = (typeof IMAGE_SIZE_CHOICES)[number];

/** How far (px) a width may be from a preset and still count as it. */
export const IMAGE_PRESET_TOLERANCE_PX = 4;

/** Pixel width of `preset` in a column `columnWidth` px wide. */
export function presetImageWidth(
  preset: ImageSizePreset,
  columnWidth: number
): number {
  return clampImageWidth(columnWidth * IMAGE_SIZE_PRESETS[preset], columnWidth);
}

/**
 * The toolbar choice that matches `width` (`null` is the natural size), or
 * `null` when it is a custom width. A width wider than the column is shown
 * at the column width, so it counts as `full`.
 */
export function activeImageSizeChoice(
  width: number | null,
  columnWidth: number,
  tolerance: number = IMAGE_PRESET_TOLERANCE_PX
): ImageSizeChoice | null {
  if (width === null) {
    return 'original';
  }
  const shown = Math.min(width, Math.floor(columnWidth));
  for (const choice of IMAGE_SIZE_CHOICES) {
    if (
      choice !== 'original' &&
      Math.abs(presetImageWidth(choice, columnWidth) - shown) <= tolerance
    ) {
      return choice;
    }
  }
  return null;
}

/** Image edge a resize handle sits on. */
export const IMAGE_EDGES = { left: 'left', right: 'right' } as const;

export type ImageEdge = (typeof IMAGE_EDGES)[keyof typeof IMAGE_EDGES];

/**
 * Width while dragging a handle `deltaX` px from where it was pressed. Images
 * are left-aligned: the right handle follows the pointer, the left one
 * mirrors it (moving it outwards, to the left, widens the image).
 */
export function dragImageWidth(
  edge: ImageEdge,
  startWidth: number,
  deltaX: number,
  maxWidth: number
): number {
  const delta = edge === IMAGE_EDGES.right ? deltaX : -deltaX;
  return clampImageWidth(startWidth + delta, maxWidth);
}
