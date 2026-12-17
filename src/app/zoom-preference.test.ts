import { describe, expect, it } from 'vitest';
import {
  APP_ZOOM_STEPS,
  APP_ZOOM_STORAGE_KEY,
  DEFAULT_APP_ZOOM,
  MAX_APP_ZOOM,
  MIN_APP_ZOOM,
  appZoomPercent,
  canZoomInApp,
  canZoomOutApp,
  clampAppZoom,
  isDefaultAppZoom,
  parseAppZoom,
  readAppZoom,
  serializeAppZoom,
  writeAppZoom,
  zoomInApp,
  zoomOutApp
} from './zoom-preference';

describe('zoom-preference', () => {
  it('steps smoothly through every supported zoom level and stops at bounds', () => {
    let zoom: number = MIN_APP_ZOOM;
    const ascending: number[] = [zoom];
    while (canZoomInApp(zoom)) {
      zoom = zoomInApp(zoom);
      ascending.push(zoom);
    }
    expect(ascending).toEqual([...APP_ZOOM_STEPS]);
    expect(zoomInApp(MAX_APP_ZOOM)).toBe(MAX_APP_ZOOM);
    expect(canZoomInApp(MAX_APP_ZOOM)).toBe(false);

    const descending: number[] = [zoom];
    while (canZoomOutApp(zoom)) {
      zoom = zoomOutApp(zoom);
      descending.push(zoom);
    }
    expect(descending).toEqual([...APP_ZOOM_STEPS].reverse());
    expect(zoomOutApp(MIN_APP_ZOOM)).toBe(MIN_APP_ZOOM);
    expect(canZoomOutApp(MIN_APP_ZOOM)).toBe(false);
  });

  it('clamps and snaps arbitrary or invalid values to supported steps', () => {
    expect(clampAppZoom(Number.NaN)).toBe(DEFAULT_APP_ZOOM);
    expect(clampAppZoom(Number.POSITIVE_INFINITY)).toBe(DEFAULT_APP_ZOOM);
    expect(clampAppZoom(0.1)).toBe(MIN_APP_ZOOM);
    expect(clampAppZoom(5)).toBe(MAX_APP_ZOOM);
    expect(clampAppZoom(1.24)).toBe(1.25);
    expect(clampAppZoom(0.88)).toBe(0.9);
  });

  it('formats zoom percentages and identifies default zoom', () => {
    expect(appZoomPercent(1)).toBe(100);
    expect(appZoomPercent(0.67)).toBe(67);
    expect(appZoomPercent(1.25)).toBe(125);
    expect(isDefaultAppZoom(1)).toBe(true);
    expect(isDefaultAppZoom(1.1)).toBe(false);
    expect(isDefaultAppZoom(0.9)).toBe(false);
  });

  it('parses, serializes, reads, and writes localStorage safely', () => {
    expect(parseAppZoom(null)).toBe(DEFAULT_APP_ZOOM);
    expect(parseAppZoom('')).toBe(DEFAULT_APP_ZOOM);
    expect(parseAppZoom('nope')).toBe(DEFAULT_APP_ZOOM);
    expect(parseAppZoom('-1')).toBe(DEFAULT_APP_ZOOM);
    expect(parseAppZoom('1.5')).toBe(1.5);
    expect(serializeAppZoom(1.25)).toBe('1.25');

    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      }
    };
    expect(readAppZoom(storage)).toBe(DEFAULT_APP_ZOOM);
    writeAppZoom(storage, 1.5);
    expect(map.get(APP_ZOOM_STORAGE_KEY)).toBe('1.5');
    expect(readAppZoom(storage)).toBe(1.5);

    const brokenStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      }
    };
    expect(readAppZoom(brokenStorage)).toBe(DEFAULT_APP_ZOOM);
    expect(() => writeAppZoom(brokenStorage, 1.5)).not.toThrow();
  });
});
