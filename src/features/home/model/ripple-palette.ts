import { DRIFT_STEPS, TONE_STEPS } from './water-glyphs';

/** Theme colours (CSS custom properties) the ripple is painted with. */
export interface RipplePalette {
  /** Wave front near the drop (`--home-ripple-front`). */
  front: string;
  /** Front colour once it has travelled far (`--home-ripple-drift`). */
  drift: string;
  /** Faint colour that strong tones fade into (`--home-ripple-trail`). */
  trail: string;
  /** Troughs: a cooler, darker family (`--home-ripple-trough`). */
  trough: string;
  fontFamily: string;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i;

/** Parses `#rgb`, `#rrggbb` or `rgb()/rgba()` (what canvas normalizes to). */
export function parseColor(value: string): Rgb | null {
  const text = value.trim();
  const hex = HEX.exec(text);
  if (hex) {
    const digits =
      hex[1].length === 3
        ? [...hex[1]].map(digit => digit + digit).join('')
        : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16)
    };
  }
  const rgb = RGB.exec(text);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  }
  return null;
}

export function mixRgb(from: Rgb, to: Rgb, amount: number): Rgb {
  const t = Math.min(1, Math.max(0, amount));
  return {
    r: Math.round(from.r + (to.r - from.r) * t),
    g: Math.round(from.g + (to.g - from.g) * t),
    b: Math.round(from.b + (to.b - from.b) * t)
  };
}

export function toCssColor({ r, g, b }: Rgb): string {
  return `rgb(${r} ${g} ${b})`;
}

/**
 * Atlas colours: `DRIFT_STEPS × TONE_STEPS` crest colours (drift major: the
 * accent drifts towards `drift` with distance and weaker tones fade into
 * `trail`), then `TONE_STEPS` trough colours fading the same way.
 */
export function buildRippleColors(
  front: Rgb,
  drift: Rgb,
  trail: Rgb,
  trough: Rgb
): Rgb[] {
  const fade = (color: Rgb, tone: number) =>
    mixRgb(color, trail, (tone / (TONE_STEPS - 1)) * 0.8);
  const colors: Rgb[] = [];
  for (let d = 0; d < DRIFT_STEPS; d += 1) {
    const head = mixRgb(front, drift, d / (DRIFT_STEPS - 1));
    for (let t = 0; t < TONE_STEPS; t += 1) {
      colors.push(fade(head, t));
    }
  }
  for (let t = 0; t < TONE_STEPS; t += 1) {
    colors.push(fade(trough, t));
  }
  return colors;
}
