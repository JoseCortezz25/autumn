/**
 * The "sea of knowledge" tide that plays when Home's New note button is
 * pressed: timeline phases, the wave's surface height field, glyph and tone
 * by depth, and the note-title fragments drifting in the water. Pure: the
 * canvas renderer only draws what these functions return.
 */

export const TIDE_PHASES = {
  rise: 'rise',
  hold: 'hold',
  recede: 'recede',
  done: 'done'
} as const;

export type TidePhase = (typeof TIDE_PHASES)[keyof typeof TIDE_PHASES];

export interface TideTiming {
  riseMs: number;
  recedeMs: number;
  /** Longest wait at full coverage for a slow note creation. */
  holdCapMs: number;
}

export const TIDE_TIMING: TideTiming = {
  riseMs: 460,
  recedeMs: 440,
  holdCapMs: 2000
};

/** `prefers-reduced-motion`: a short plain crossfade instead of the wave. */
export const REDUCED_TIDE_TIMING: TideTiming = {
  riseMs: 140,
  recedeMs: 200,
  holdCapMs: 2000
};

export interface TideFrame {
  phase: TidePhase;
  /** 0–1 within the phase. */
  progress: number;
}

/**
 * Phase at `elapsedMs`. The water recedes once creation settled and the
 * rise is over, or after `holdCapMs` at full coverage regardless.
 */
export function tideFrameAt(
  elapsedMs: number,
  settledAtMs: number | null,
  timing: TideTiming = TIDE_TIMING
): TideFrame {
  const { riseMs, recedeMs, holdCapMs } = timing;
  if (elapsedMs < riseMs) {
    return {
      phase: TIDE_PHASES.rise,
      progress: Math.max(0, elapsedMs / riseMs)
    };
  }
  const cappedStart = riseMs + holdCapMs;
  const recedeStart =
    settledAtMs === null
      ? cappedStart
      : Math.min(cappedStart, Math.max(riseMs, settledAtMs));
  if (elapsedMs < recedeStart) {
    return {
      phase: TIDE_PHASES.hold,
      progress: holdCapMs > 0 ? (elapsedMs - riseMs) / holdCapMs : 1
    };
  }
  if (elapsedMs < recedeStart + recedeMs) {
    return {
      phase: TIDE_PHASES.recede,
      progress: (elapsedMs - recedeStart) / recedeMs
    };
  }
  return { phase: TIDE_PHASES.done, progress: 1 };
}

/**
 * The rise is over: the main area has been fully under water, so the new
 * note may swap in unseen.
 */
export function hasTideCovered(frame: TideFrame): boolean {
  return frame.phase !== TIDE_PHASES.rise;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeInQuad(t: number): number {
  return t * t;
}

/** Swell amplitude (px) for a main area `height` px tall. */
export function swellAmplitude(height: number): number {
  return Math.min(54, Math.max(14, height * 0.065));
}

/**
 * Head room above the mean surface the crest can reach: the swells plus the
 * crest band of dense glyphs, so "past the top" really covers the top row.
 */
function crestReach(amplitude: number): number {
  return amplitude * 1.6 + 30;
}

/** Wave height multiplier per phase: a surge rising, calm while holding. */
export function phaseAmplitude(frame: TideFrame): number {
  switch (frame.phase) {
    case TIDE_PHASES.rise:
      return 1;
    case TIDE_PHASES.hold:
      return 0.55;
    case TIDE_PHASES.recede:
      return 0.55 + 0.35 * frame.progress;
    case TIDE_PHASES.done:
      return 0;
  }
}

/** Mean surface y (px from the top; smaller is higher) for the frame. */
export function waterLevel(
  frame: TideFrame,
  height: number,
  amplitude: number
): number {
  const below = height + crestReach(amplitude);
  const above = -crestReach(amplitude);
  switch (frame.phase) {
    case TIDE_PHASES.rise:
      return below + (above - below) * easeInOutCubic(frame.progress);
    case TIDE_PHASES.hold:
      return above;
    case TIDE_PHASES.recede:
      return above + (below - above) * easeInQuad(frame.progress);
    case TIDE_PHASES.done:
      return below;
  }
}

/** Opacity of the whole tide layer (the water dissolves as it recedes). */
export function tideOpacity(frame: TideFrame): number {
  if (frame.phase === TIDE_PHASES.done) {
    return 0;
  }
  if (frame.phase !== TIDE_PHASES.recede) {
    return 1;
  }
  const fade = (frame.progress - 0.35) / 0.65;
  return fade <= 0 ? 1 : Math.max(0, 1 - fade * fade);
}

/** Smooth 1D value noise in [-1, 1]. */
export function valueNoise(x: number): number {
  const cell = Math.floor(x);
  const t = x - cell;
  const smooth = t * t * (3 - 2 * t);
  const a = hash1(cell);
  const b = hash1(cell + 1);
  return (a + (b - a) * smooth) * 2 - 1;
}

function hash1(n: number): number {
  let h = Math.imul(n | 0, 374_761_393) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  h ^= h >>> 16;
  return (h >>> 0) / 4_294_967_296;
}

/**
 * Surface offset (px, positive is lower) at column x: three swells of
 * different lengths travelling sideways in both directions plus value
 * noise, so the crest is never flat or periodic-looking.
 */
export function surfaceOffset(
  x: number,
  timeSeconds: number,
  width: number,
  amplitude: number
): number {
  const span = Math.max(width, 1);
  const tau = Math.PI * 2;
  const long = Math.sin((tau * x) / (span * 0.95) + 2.1 * timeSeconds);
  const medium = Math.sin((tau * x) / (span * 0.38) - 3.4 * timeSeconds + 1.7);
  const short = Math.sin((tau * x) / (span * 0.14) + 5.2 * timeSeconds + 4.1);
  const noise = valueNoise(x / 46 + timeSeconds * 1.3);
  return amplitude * (0.5 * long + 0.3 * medium + 0.12 * short + 0.18 * noise);
}

/** Glyphs, sparse → dense; index 0 (space) is never drawn. */
export const TIDE_GLYPHS = [
  ' ',
  '.',
  '·',
  ':',
  '-',
  '~',
  '∿',
  '≈',
  '≋',
  '%',
  '#'
];
/** Colour steps from crest (0, accent) to the deep (last, muted). */
export const TIDE_TONES = 6;

export interface TideCell {
  glyph: number;
  tone: number;
  /** 0–1 extra alpha for spray and the sparse deep. */
  alpha: number;
}

/** Depth (cells below the surface) at which the water reads as "deep". */
const DEEP_CELLS = 7;

/**
 * Appearance of a cell `depthCells` below the surface (negative is above:
 * spray). `jitter` and `shimmer` are 0–1 noise (per cell, and moving);
 * `current` (0–1) marks the slow undercurrent bands that keep the deep
 * water moving. `null` means draw nothing (the plain water colour shows).
 */
export function tideCell(
  depthCells: number,
  jitter: number,
  shimmer: number,
  current = 0
): TideCell | null {
  const last = TIDE_GLYPHS.length - 1;
  if (depthCells < 0) {
    // Spray flung off the crest: sparse dots just above it.
    const height = -depthCells;
    if (height > 1.6 || jitter > 0.32 * (1 - height / 1.6)) {
      return null;
    }
    return {
      glyph: jitter < 0.08 ? 3 : 2,
      tone: 0,
      alpha: 0.85 - height * 0.4
    };
  }
  if (depthCells < 1) {
    // The crest: the densest glyphs, in the accent.
    return {
      glyph: last - (jitter < 0.35 ? 2 : jitter < 0.7 ? 1 : 0),
      tone: 0,
      alpha: 1
    };
  }
  const depth = Math.min(depthCells / DEEP_CELLS, 1);
  // Density thins with depth; the deep keeps a shimmering sparse texture.
  const density = 1 - depth * 0.74 + current * 0.45;
  if (shimmer > density + 0.1) {
    return null;
  }
  const level =
    (1 - depth) * (last - 2) +
    (jitter - 0.5) * 2.2 +
    (shimmer - 0.5) +
    current * 4;
  const glyph = Math.max(1, Math.min(last - 1, Math.round(level)));
  const tone = Math.min(
    TIDE_TONES - 1,
    Math.max(1, Math.round(depth * (TIDE_TONES - 1) + (jitter - 0.5)))
  );
  return { glyph, tone, alpha: 1 - depth * 0.35 };
}

/**
 * Undercurrent strength (0–1) at a cell: narrow diagonal bands, bent by
 * noise, drifting sideways over time.
 */
export function undercurrent(
  column: number,
  row: number,
  timeSeconds: number
): number {
  const bend = valueNoise(column * 0.045 + row * 0.21) * 2.2;
  const wave = Math.sin(column * 0.075 + row * 0.62 - timeSeconds * 2.6 + bend);
  return wave <= 0 ? 0 : wave ** 8;
}

export type RandomSource = () => number;

export interface KnowledgeFragment {
  text: string;
  /** Start position as 0–1 of the area. */
  x: number;
  y: number;
  /** Sideways drift (px/s; sign is the direction). */
  drift: number;
  /** Bobbing phase (rad). */
  phase: number;
}

const MAX_FRAGMENT_CHARS = 26;

/** Shortens a title to a fragment that fits the water (word boundary). */
export function toFragmentText(title: string): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_FRAGMENT_CHARS) {
    return clean;
  }
  const cut = clean.slice(0, MAX_FRAGMENT_CHARS);
  const space = cut.lastIndexOf(' ');
  return `${(space > 8 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Up to `count` distinct fragments of the user's note titles, spread over
 * the area in horizontal bands so they never stack on each other.
 */
export function pickKnowledgeFragments(
  titles: ReadonlyArray<string>,
  count: number,
  random: RandomSource
): KnowledgeFragment[] {
  const unique = [...new Set(titles.map(toFragmentText))].filter(
    text => text.length > 0
  );
  const pool = [...unique];
  const picked: string[] = [];
  while (picked.length < count && pool.length > 0) {
    const index = Math.floor(random() * pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked.map((text, index) => {
    const band = (index + 0.5) / picked.length;
    return {
      text,
      x: 0.06 + random() * 0.6,
      y: 0.14 + band * 0.74 + (random() - 0.5) * 0.06,
      drift: (random() < 0.5 ? -1 : 1) * (14 + random() * 22),
      phase: random() * Math.PI * 2
    };
  });
}
