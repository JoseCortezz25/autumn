import { describe, expect, it } from 'vitest';
import {
  IMAGE_ZOOM_FIT,
  canZoomIn,
  canZoomOut,
  zoomIn,
  zoomOut,
  zoomPercent,
  zoomedImageSize
} from './image-zoom';

describe('image zoom', () => {
  it('steps up and down from the fitted size', () => {
    expect(zoomIn(IMAGE_ZOOM_FIT)).toBe(1.5);
    expect(zoomOut(IMAGE_ZOOM_FIT)).toBe(0.75);
  });

  it('snaps an off-step zoom to the neighbouring step', () => {
    expect(zoomIn(1.2)).toBe(1.5);
    expect(zoomOut(1.2)).toBe(1);
  });

  it('clamps at both ends', () => {
    expect(zoomIn(4)).toBe(4);
    expect(zoomOut(0.5)).toBe(0.5);
    expect(canZoomIn(4)).toBe(false);
    expect(canZoomOut(0.5)).toBe(false);
    expect(canZoomIn(IMAGE_ZOOM_FIT)).toBe(true);
    expect(canZoomOut(IMAGE_ZOOM_FIT)).toBe(true);
  });

  it('reports the zoom as a whole percentage', () => {
    expect(zoomPercent(0.75)).toBe(75);
    expect(zoomPercent(1.5)).toBe(150);
  });
});

describe('zoomedImageSize', () => {
  const available = { width: 800, height: 600 };

  it('fits a large image inside the available area', () => {
    expect(
      zoomedImageSize({ width: 2000, height: 1000 }, available, 1)
    ).toEqual({ width: 800, height: 400 });
  });

  it('never enlarges a small image when fitted', () => {
    expect(zoomedImageSize({ width: 200, height: 100 }, available, 1)).toEqual({
      width: 200,
      height: 100
    });
  });

  it('scales the fitted size by the zoom', () => {
    expect(
      zoomedImageSize({ width: 2000, height: 1000 }, available, 2)
    ).toEqual({ width: 1600, height: 800 });
    expect(
      zoomedImageSize({ width: 2000, height: 1000 }, available, 0.5)
    ).toEqual({ width: 400, height: 200 });
  });

  it('draws nothing for an image without a size', () => {
    expect(zoomedImageSize({ width: 0, height: 0 }, available, 1)).toEqual({
      width: 0,
      height: 0
    });
  });
});
