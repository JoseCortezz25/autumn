/**
 * Maps the simulated height of a cell to its ASCII appearance: glyph from a
 * density ramp by |height|, colour family by sign (crest vs trough), colour
 * step by magnitude, and a small refraction offset from the local gradient.
 */

/** Density ramp, sparse → dense; index 0 (space) is never drawn. */
export const GLYPH_RAMP = ' .:-=+*#%@';
/** Brightness steps per colour family (0 = strongest). */
export const TONE_STEPS = 4;
/** Hue-drift steps for crests, from the drop outwards. */
export const DRIFT_STEPS = 4;

export const WATER_GLYPH_CONFIG = {
  /** |height| that maps to full intensity. */
  fullHeight: 0.42,
  /** Cells dimmer than this are not drawn. */
  minVisibleIntensity: 0.11,
  /** Pixels of glyph offset per unit of height gradient, and its cap. */
  refraction: 7,
  maxOffset: 3
} as const;

export function heightIntensity(height: number): number {
  const magnitude =
    (height < 0 ? -height : height) / WATER_GLYPH_CONFIG.fullHeight;
  // Gentle gamma so faint wakes still read as texture.
  return magnitude >= 1 ? 1 : Math.sqrt(magnitude);
}

/** Denser glyphs for stronger cells; `jitter` (0–1) breaks up banding. */
export function glyphIndex(intensity: number, jitter: number): number {
  const last = GLYPH_RAMP.length - 1;
  const raw = Math.round(intensity * last + (jitter - 0.5) * 1.5);
  return raw < 1 ? 1 : raw > last ? last : raw;
}

export function toneIndex(intensity: number): number {
  const step = Math.floor((1 - intensity) * TONE_STEPS);
  return step < 0 ? 0 : step >= TONE_STEPS ? TONE_STEPS - 1 : step;
}

/** 0 near the drop, `DRIFT_STEPS - 1` at `reach` and beyond. */
export function driftIndex(distance: number, reach: number): number {
  if (reach <= 0) {
    return 0;
  }
  const step = Math.floor((distance / reach) * DRIFT_STEPS);
  return step < 0 ? 0 : step >= DRIFT_STEPS ? DRIFT_STEPS - 1 : step;
}

/**
 * Atlas row of a cell: crests use `DRIFT_STEPS × TONE_STEPS` rows (drift
 * major), troughs the `TONE_STEPS` rows after them.
 */
export function colorRow(
  height: number,
  intensity: number,
  drift: number
): number {
  const tone = toneIndex(intensity);
  return height >= 0
    ? drift * TONE_STEPS + tone
    : DRIFT_STEPS * TONE_STEPS + tone;
}

/** Glyph shift (px) along the surface slope, like light bent by water. */
export function refractionOffset(gradient: number): number {
  const { refraction, maxOffset } = WATER_GLYPH_CONFIG;
  const offset = gradient * refraction;
  return offset > maxOffset
    ? maxOffset
    : offset < -maxOffset
      ? -maxOffset
      : offset;
}

/** Deterministic per-cell noise in [0, 1). */
export function cellJitter(column: number, row: number): number {
  let hash = Math.imul(column, 374_761_393) ^ Math.imul(row, 668_265_263);
  hash = Math.imul(hash ^ (hash >>> 13), 1_274_126_177);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4_294_967_296;
}
