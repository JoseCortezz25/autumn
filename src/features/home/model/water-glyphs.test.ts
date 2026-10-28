import { describe, expect, it } from 'vitest';
import {
  DRIFT_STEPS,
  GLYPH_RAMP,
  TONE_STEPS,
  WATER_GLYPH_CONFIG,
  cellJitter,
  colorRow,
  driftIndex,
  glyphIndex,
  heightIntensity,
  refractionOffset,
  toneIndex
} from './water-glyphs';

describe('water glyphs', () => {
  it('maps |height| to intensity symmetrically, saturating', () => {
    expect(heightIntensity(0)).toBe(0);
    expect(heightIntensity(WATER_GLYPH_CONFIG.fullHeight)).toBe(1);
    expect(heightIntensity(-0.1)).toBeCloseTo(heightIntensity(0.1));
    expect(heightIntensity(10)).toBe(1);
  });

  it('picks denser glyphs for stronger cells, never the blank', () => {
    const last = GLYPH_RAMP.length - 1;
    expect(glyphIndex(1, 0.5)).toBe(last);
    expect(glyphIndex(0, 0)).toBe(1);
    expect(glyphIndex(0.4, 0.5)).toBeLessThan(glyphIndex(0.9, 0.5));
  });

  it('colours crests by drift and tone, troughs with their own family', () => {
    expect(toneIndex(1)).toBe(0);
    expect(toneIndex(0)).toBe(TONE_STEPS - 1);
    expect(colorRow(0.3, 1, 0)).toBe(0);
    expect(colorRow(0.3, 1, DRIFT_STEPS - 1)).toBe(
      (DRIFT_STEPS - 1) * TONE_STEPS
    );
    expect(colorRow(-0.3, 1, 2)).toBe(DRIFT_STEPS * TONE_STEPS);
    expect(colorRow(-0.3, 0, 2)).toBe(
      DRIFT_STEPS * TONE_STEPS + TONE_STEPS - 1
    );
    expect(driftIndex(0, 100)).toBe(0);
    expect(driftIndex(100, 100)).toBe(DRIFT_STEPS - 1);
    expect(driftIndex(5, 0)).toBe(0);
  });

  it('bends glyphs along the slope, within a cap', () => {
    expect(refractionOffset(0)).toBe(0);
    expect(refractionOffset(0.1)).toBeCloseTo(
      0.1 * WATER_GLYPH_CONFIG.refraction
    );
    expect(refractionOffset(10)).toBe(WATER_GLYPH_CONFIG.maxOffset);
    expect(refractionOffset(-10)).toBe(-WATER_GLYPH_CONFIG.maxOffset);
  });

  it('jitters deterministically in [0, 1)', () => {
    const values = Array.from({ length: 200 }, (_, i) =>
      cellJitter(i % 20, Math.floor(i / 20))
    );
    expect(values.every(value => value >= 0 && value < 1)).toBe(true);
    expect(cellJitter(3, 4)).toBe(cellJitter(3, 4));
  });
});
