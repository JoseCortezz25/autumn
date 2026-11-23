import { describe, expect, it } from 'vitest';
import { buildPdfDocument } from './markdown-to-pdf';
import {
  PX_TO_PT,
  countMissingImages,
  layoutImageRow,
  placeImageRow
} from './pdf-image-layout';
import type { ImageDimensions } from './pdf-image-layout';
import type { PdfImageRef } from './pdf-document';

const LIMITS = { maxWidth: 500, maxHeight: 600, gap: 10 };
const ID_A = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
const ID_B = '11111111-2222-4333-8444-555555555555';

function ref(imageId: string | null, width: number | null = null): PdfImageRef {
  return { imageId, alt: imageId ? 'alt' : 'remote', width };
}

describe('layoutImageRow', () => {
  it('converts |N widths and natural widths from px to pt', () => {
    expect(
      layoutImageRow(
        [{ dimensions: { width: 800, height: 400 }, requestedWidth: 300 }],
        LIMITS
      )
    ).toEqual([{ width: 300 * PX_TO_PT, height: 112.5 }]);
    expect(
      layoutImageRow(
        [{ dimensions: { width: 200, height: 100 }, requestedWidth: null }],
        LIMITS
      )
    ).toEqual([{ width: 150, height: 75 }]);
  });

  it('scales a wide image down to the column width', () => {
    expect(
      layoutImageRow(
        [{ dimensions: { width: 2000, height: 1000 }, requestedWidth: null }],
        LIMITS
      )
    ).toEqual([{ width: 500, height: 250 }]);
  });

  it('shares the width between 2+ images in a row', () => {
    const boxes = layoutImageRow(
      [
        { dimensions: { width: 1000, height: 1000 }, requestedWidth: null },
        { dimensions: { width: 1000, height: 500 }, requestedWidth: null }
      ],
      LIMITS
    );
    expect(boxes[0].width + boxes[1].width + LIMITS.gap).toBeCloseTo(500);
    expect(boxes[0].width).toBeCloseTo(245);
    expect(boxes[0].height).toBeCloseTo(245);
    expect(boxes[1].height).toBeCloseTo(122.5);
  });

  it('keeps a row that already fits at its own sizes', () => {
    expect(
      layoutImageRow(
        [
          { dimensions: { width: 100, height: 100 }, requestedWidth: 100 },
          { dimensions: { width: 100, height: 50 }, requestedWidth: 200 }
        ],
        LIMITS
      )
    ).toEqual([
      { width: 75, height: 75 },
      { width: 150, height: 75 }
    ]);
  });

  it('keeps tall images within one page, preserving the aspect ratio', () => {
    const [box] = layoutImageRow(
      [{ dimensions: { width: 400, height: 4000 }, requestedWidth: null }],
      LIMITS
    );
    expect(box.height).toBeCloseTo(600);
    expect(box.width).toBeCloseTo(60);
  });
});

describe('placeImageRow', () => {
  const assets = new Map<string, ImageDimensions>([
    [ID_A, { width: 400, height: 200 }]
  ]);

  it('lays out found images and keeps missing ones as placeholders', () => {
    const placed = placeImageRow(
      [ref(ID_A, 200), ref(ID_B), ref(null)],
      assets,
      LIMITS
    );
    expect(placed.map(item => item.kind)).toEqual([
      'image',
      'missing',
      'missing'
    ]);
    expect(placed[0]).toMatchObject({
      kind: 'image',
      box: { width: 150, height: 75 }
    });
  });

  it('gives missing images no share of the width', () => {
    const placed = placeImageRow([ref(ID_B), ref(ID_A, 2000)], assets, LIMITS);
    expect(placed[1]).toMatchObject({
      kind: 'image',
      box: { width: 500, height: 250 }
    });
  });
});

describe('countMissingImages', () => {
  it('counts unloaded ids once and every foreign source', () => {
    const blocks = buildPdfDocument(
      [
        `![a](notacion-image://${ID_A})`,
        `![b](notacion-image://${ID_B}) ![b again](notacion-image://${ID_B})`,
        '![remote](https://example.com/x.png)'
      ].join('\n\n')
    );
    expect(countMissingImages(blocks, new Set([ID_A]))).toBe(2);
    expect(countMissingImages(blocks, new Set([ID_A, ID_B]))).toBe(1);
    expect(countMissingImages(buildPdfDocument('text'), new Set())).toBe(0);
  });
});
