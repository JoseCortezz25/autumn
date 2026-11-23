import { listPdfImages } from './markdown-to-pdf';
import type { PdfBlock, PdfImageRef } from './pdf-document';

/** CSS pixels → PDF points (96 px and 72 pt per inch). */
export const PX_TO_PT = 0.75;

/** Intrinsic size of a loaded image, in pixels. */
export interface ImageDimensions {
  width: number;
  height: number;
}

/** Size of an image on the page, in points. */
export interface ImageBox {
  width: number;
  height: number;
}

export interface ImageRowLimits {
  /** Width available to the row (the text column at that nesting level). */
  maxWidth: number;
  /** Tallest image that still fits on one page. */
  maxHeight: number;
  /** Space between two images of a row. */
  gap: number;
}

export interface ImageRowItem {
  dimensions: ImageDimensions;
  /** `|N` width in CSS pixels, or `null` for the natural width. */
  requestedWidth: number | null;
}

/**
 * Page sizes of one row of images. Each image starts at its `|N` width (or
 * its natural width), converted from CSS pixels to points. When the row is
 * wider than `maxWidth` every image shrinks by the same factor, so 2+ images
 * share the width side by side; the tallest image is then kept within
 * `maxHeight`. Aspect ratios never change.
 */
export function layoutImageRow(
  items: ReadonlyArray<ImageRowItem>,
  limits: ImageRowLimits
): ImageBox[] {
  if (items.length === 0) {
    return [];
  }
  const widths = items.map(
    item => (item.requestedWidth ?? item.dimensions.width) * PX_TO_PT
  );
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const space = Math.max(1, limits.maxWidth - limits.gap * (items.length - 1));
  const widthScale = totalWidth > space ? space / totalWidth : 1;
  const boxes = items.map((item, index) => {
    const width = widths[index] * widthScale;
    const ratio =
      item.dimensions.width > 0
        ? item.dimensions.height / item.dimensions.width
        : 1;
    return { width, height: width * ratio };
  });
  const tallest = Math.max(...boxes.map(box => box.height));
  const heightScale =
    tallest > limits.maxHeight ? limits.maxHeight / tallest : 1;
  return boxes.map(box => ({
    width: box.width * heightScale,
    height: box.height * heightScale
  }));
}

export type PlacedImage<TAsset> =
  | { kind: 'image'; ref: PdfImageRef; asset: TAsset; box: ImageBox }
  /** Not an app image, or its bytes could not be loaded. */
  | { kind: 'missing'; ref: PdfImageRef };

/**
 * Resolves one row of image references against the loaded assets and lays
 * the found ones out together. Missing images keep their place in the list
 * (rendered as a short placeholder) and take no width.
 */
export function placeImageRow<TAsset extends ImageDimensions>(
  refs: ReadonlyArray<PdfImageRef>,
  assets: ReadonlyMap<string, TAsset>,
  limits: ImageRowLimits
): Array<PlacedImage<TAsset>> {
  const found = refs.flatMap(ref => {
    const asset = ref.imageId ? assets.get(ref.imageId) : undefined;
    return asset ? [{ ref, asset }] : [];
  });
  const boxes = layoutImageRow(
    found.map(({ ref, asset }) => ({
      dimensions: asset,
      requestedWidth: ref.width
    })),
    limits
  );
  let next = 0;
  return refs.map(ref => {
    const match = found[next];
    if (match && match.ref === ref) {
      const box = boxes[next];
      next += 1;
      return { kind: 'image', ref, asset: match.asset, box };
    }
    return { kind: 'missing', ref };
  });
}

/**
 * Image references of the document that will show as a placeholder: stored
 * images that could not be loaded (each id once) and sources that are not
 * app images.
 */
export function countMissingImages(
  blocks: ReadonlyArray<PdfBlock>,
  loadedIds: ReadonlySet<string> | ReadonlyMap<string, unknown>
): number {
  const missingIds = new Set<string>();
  let foreign = 0;
  for (const image of listPdfImages(blocks)) {
    if (image.imageId === null) {
      foreign += 1;
    } else if (!loadedIds.has(image.imageId)) {
      missingIds.add(image.imageId);
    }
  }
  return missingIds.size + foreign;
}
