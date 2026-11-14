import { describe, expect, it } from 'vitest';
import { intersectRects } from './tooltip-space';

describe('intersectRects', () => {
  it('keeps only the overlap of both rectangles', () => {
    expect(
      intersectRects(
        { top: 0, left: 0, bottom: 800, right: 1200 },
        { top: 40, left: 600, bottom: 900, right: 1500 }
      )
    ).toEqual({ top: 40, left: 600, bottom: 800, right: 1200 });
  });
});
