import { describe, expect, it } from 'vitest';
import {
  buildRippleColors,
  mixRgb,
  parseColor,
  toCssColor
} from './ripple-palette';
import { DRIFT_STEPS, TONE_STEPS } from './water-glyphs';

describe('ripple palette', () => {
  it('parses the colour forms canvas normalizes to', () => {
    expect(parseColor('#b4491f')).toEqual({ r: 180, g: 73, b: 31 });
    expect(parseColor(' #fff ')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual({
      r: 10,
      g: 20,
      b: 30
    });
    expect(parseColor('rgb(1 2 3)')).toEqual({ r: 1, g: 2, b: 3 });
    expect(parseColor('tomato')).toBeNull();
  });

  it('mixes and serializes', () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 255, g: 255, b: 255 };
    expect(mixRgb(black, white, 0.5)).toEqual({ r: 128, g: 128, b: 128 });
    expect(mixRgb(black, white, 2)).toEqual(white);
    expect(toCssColor(white)).toBe('rgb(255 255 255)');
  });

  it('lays crest colours out by drift then tone, then troughs', () => {
    const front = { r: 200, g: 0, b: 0 };
    const drift = { r: 0, g: 0, b: 200 };
    const trail = { r: 100, g: 100, b: 100 };
    const trough = { r: 0, g: 120, b: 120 };
    const colors = buildRippleColors(front, drift, trail, trough);
    expect(colors).toHaveLength((DRIFT_STEPS + 1) * TONE_STEPS);
    expect(colors[0]).toEqual(front);
    expect(colors[(DRIFT_STEPS - 1) * TONE_STEPS]).toEqual(drift);
    expect(colors[DRIFT_STEPS * TONE_STEPS]).toEqual(trough);
    // The deepest tone leans strongly to the trail colour.
    const deepest = colors[TONE_STEPS - 1];
    expect(Math.abs(deepest.r - trail.r)).toBeLessThan(30);
  });
});
