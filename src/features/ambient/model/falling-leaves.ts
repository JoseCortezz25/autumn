/**
 * Pure simulation of the falling ASCII leaves (Ctrl+L): spawn schedule,
 * physics step and sprite frame selection. Turning off stops spawning; the
 * leaves already falling finish their fall out of the window.
 * The canvas renderer only draws what `stepLeafSimulation` returns.
 */

export type RandomSource = () => number;

/** One frame of a leaf sprite: rows of glyphs, centred on the midrib column. */
export type LeafFrame = ReadonlyArray<string>;

/**
 * Multi-line ASCII leaves, one entry per species. Frames walk the leaf
 * through half a turn around its midrib: face-on, three-quarter, narrow,
 * edge-on (a thin stroke), then the back (lighter `:` midrib) widening again,
 * so swapping frames reads as a 3D flutter. Midrib and veins use dense
 * strokes, the outline lighter ones (see `leafGlyphShade`).
 */
export const LEAF_SPRITES: ReadonlyArray<ReadonlyArray<LeafFrame>> = [
  // Maple: five lobes, serrated edge, veins fanning from the stem.
  [
    ['    ^    ', ' \\_\\|/_/ ', '<__\\|/__>', '  /_|_\\  ', '    |    '],
    ['   ^   ', ' \\\\|// ', '<_\\|/_>', ' /_|_\\ ', '   |   '],
    ['  ^  ', ' \\|/ ', '<\\|/>', ' /|\\ ', '  |  '],
    ['.', '|', '|', '|', "'"],
    ['  ^  ', ' \\:/ ', '<\\:/>', ' /:\\ ', '  |  '],
    ['   ^   ', ' \\\\:// ', '<_\\:/_>', ' /_:_\\ ', '   |   ']
  ],
  // Oval (beech-like): pointed tip, paired veins.
  [
    ['  .^.  ', ' /\\|/\\ ', '(\\\\|//)', ' \\\\|// ', '  \\|/  ', '   |   '],
    [' .^. ', '/\\|/\\', '(\\|/)', ' \\|/ ', '  |  '],
    ['.', '|', '|', '|', "'"],
    [' .^. ', '/ : \\', '( : )', ' \\:/ ', '  |  ']
  ],
  // Willow: long and narrow, herringbone veins.
  [
    ['  ^  ', ' /|\\ ', ' /|\\ ', ' /|\\ ', ' \\|/ ', '  |  '],
    [' ^ ', '/|\\', '/|\\', '/|\\', '\\|/', ' | '],
    ['.', '|', '|', '|', '|', "'"],
    [' ^ ', '/:\\', '/:\\', '/:\\', '\\:/', ' | ']
  ],
  // Small round (aspen-like): wide blade, short stem.
  [
    [' .-. ', '(\\|/)', ' \\_/ ', '  |  '],
    ['.-.', '(|)', '\\_/', ' | '],
    ['.', '|', '|', "'"],
    [' .-. ', '( : )', ' \\_/ ', '  |  ']
  ]
];

/** Relative spawn weight of each species (same order as `LEAF_SPRITES`). */
const SPRITE_WEIGHTS = [0.3, 0.26, 0.22, 0.22] as const;

/**
 * Font weight per glyph: the midrib and stem are drawn heaviest, veins and
 * serrations a little lighter, the back face's dotted midrib lightest. (The
 * leaf is drawn opaque and faded as a whole, so overlapping strokes never
 * compound into darker blots.)
 */
export function leafGlyphWeight(glyph: string): number {
  if (glyph === '|') {
    return 700;
  }
  if (glyph === '\\' || glyph === '/') {
    return 600;
  }
  if (glyph === ':' || glyph === '.' || glyph === "'" || glyph === '`') {
    return 400;
  }
  return 500;
}

/** Leaf colours: muted text, subtle text, accent, warm amber, deep rust. */
export const LEAF_TONES = {
  muted: 0,
  subtle: 1,
  accent: 2,
  warm: 3,
  rust: 4
} as const;

export type LeafTone = (typeof LEAF_TONES)[keyof typeof LEAF_TONES];

const TONE_WEIGHTS: ReadonlyArray<readonly [LeafTone, number]> = [
  [LEAF_TONES.muted, 0.3],
  [LEAF_TONES.subtle, 0.16],
  [LEAF_TONES.accent, 0.18],
  [LEAF_TONES.warm, 0.22],
  [LEAF_TONES.rust, 0.14]
];

type Range = readonly [number, number];

export interface LeafConfig {
  maxLeaves: number;
  /** Spawn rate (leaves/s) once the ramp is over. */
  spawnPerSecond: number;
  /** Seconds the spawn rate takes to ramp up: a calm trickle, never a burst. */
  rampSeconds: number;
  /** Share of `spawnPerSecond` right after turning on. */
  initialRateShare: number;
  /** Spawn credit right after turning on (1 spawns a leaf). */
  initialCredit: number;
  fallSpeed: Range;
  /** Side-to-side sway amplitude (px) and angular frequency (rad/s). */
  swayAmplitude: Range;
  swayFrequency: Range;
  /** Steady breeze (px/s) added to every leaf. */
  breeze: number;
  /** Continuous spin (rad/s) for spinning leaves; 0 disables it. */
  spin: Range;
  /** Share of leaves that spin; the rest only rock. */
  spinShare: number;
  /** Max rocking angle (rad) applied to the drawn glyphs. */
  tilt: number;
  fontSize: Range;
  opacity: Range;
  fadeInSeconds: number;
}

export const LEAF_CONFIG: LeafConfig = {
  maxLeaves: 22,
  spawnPerSecond: 0.7,
  rampSeconds: 7,
  initialRateShare: 0.25,
  initialCredit: 0.82,
  fallSpeed: [20, 46],
  swayAmplitude: [14, 46],
  swayFrequency: [0.55, 1.25],
  breeze: 7,
  spin: [0.35, 1.1],
  spinShare: 0.4,
  tilt: 0.42,
  fontSize: [10, 15],
  opacity: [0.42, 0.8],
  fadeInSeconds: 1.2
};

/** `prefers-reduced-motion`: fewer, slower leaves that never sway or spin. */
export const REDUCED_LEAF_CONFIG: LeafConfig = {
  ...LEAF_CONFIG,
  maxLeaves: 8,
  spawnPerSecond: 0.25,
  fallSpeed: [10, 18],
  swayAmplitude: [0, 0],
  breeze: 0,
  spin: [0, 0],
  spinShare: 0,
  tilt: 0
};

export interface Leaf {
  id: number;
  sprite: number;
  tone: LeafTone;
  /** Sway centre (px); the drawn x adds the sway. */
  baseX: number;
  y: number;
  fallSpeed: number;
  swayAmplitude: number;
  swayFrequency: number;
  swayPhase: number;
  /** Turning angle (rad) that selects the sprite frame. */
  angle: number;
  spin: number;
  fontSize: number;
  opacity: number;
  ageSeconds: number;
}

export interface LeafSimulation {
  leaves: ReadonlyArray<Leaf>;
  isSpawning: boolean;
  /** Seconds since the leaves were (re)turned on: drives the ramp. */
  activeSeconds: number;
  spawnCredit: number;
  nextId: number;
}

export interface LeafBounds {
  width: number;
  height: number;
}

export function createLeafSimulation(): LeafSimulation {
  return {
    leaves: [],
    isSpawning: false,
    activeSeconds: 0,
    spawnCredit: 0,
    nextId: 1
  };
}

/**
 * Turning on (re)starts the gentle ramp; turning off only stops new leaves:
 * the ones in the air keep falling until they leave the window.
 */
export function setLeavesActive(
  simulation: LeafSimulation,
  isActive: boolean,
  config: LeafConfig = LEAF_CONFIG
): LeafSimulation {
  if (isActive === simulation.isSpawning) {
    return simulation;
  }
  return isActive
    ? {
        ...simulation,
        isSpawning: true,
        activeSeconds: 0,
        spawnCredit: config.initialCredit
      }
    : { ...simulation, isSpawning: false, spawnCredit: 0 };
}

function smoothstep(value: number): number {
  const t = value <= 0 ? 0 : value >= 1 ? 1 : value;
  return t * t * (3 - 2 * t);
}

/** Leaves per second `activeSeconds` after turning on. */
export function spawnRate(activeSeconds: number, config: LeafConfig): number {
  const ramp = smoothstep(activeSeconds / config.rampSeconds);
  return (
    config.spawnPerSecond *
    (config.initialRateShare + (1 - config.initialRateShare) * ramp)
  );
}

function between([min, max]: Range, random: RandomSource): number {
  return min + (max - min) * random();
}

function pickWeighted<T>(
  entries: ReadonlyArray<readonly [T, number]>,
  random: RandomSource
): T {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll < 0) {
      return value;
    }
  }
  return entries[entries.length - 1][0];
}

export function createLeaf(
  id: number,
  bounds: LeafBounds,
  config: LeafConfig,
  random: RandomSource
): Leaf {
  const fontSize = between(config.fontSize, random);
  const isSpinning = random() < config.spinShare;
  const spinSign = random() < 0.5 ? -1 : 1;
  return {
    id,
    sprite: pickWeighted(
      SPRITE_WEIGHTS.map((weight, index) => [index, weight] as const),
      random
    ),
    tone: pickWeighted(TONE_WEIGHTS, random),
    // A little past both edges: the breeze carries leaves in from the left.
    baseX: -40 + random() * (bounds.width + 60),
    // Fully above the window, so leaves drift in rather than pop in.
    y: -leafRadius(fontSize) * (1 + random()),
    // Bigger (nearer) leaves fall a bit faster: cheap parallax.
    fallSpeed:
      between(config.fallSpeed, random) *
      (0.8 +
        (0.4 * (fontSize - config.fontSize[0])) /
          Math.max(1, config.fontSize[1] - config.fontSize[0])),
    swayAmplitude: between(config.swayAmplitude, random),
    swayFrequency: between(config.swayFrequency, random),
    swayPhase: random() * Math.PI * 2,
    angle: random() * Math.PI,
    spin: isSpinning ? spinSign * between(config.spin, random) : 0,
    fontSize,
    opacity: between(config.opacity, random),
    ageSeconds: 0
  };
}

/** Drawn x (px): sway centre plus the side-to-side swing. */
export function leafX(leaf: Leaf): number {
  return leaf.baseX + leaf.swayAmplitude * Math.sin(leaf.swayPhase);
}

/** Rocking angle (rad) of the glyphs, following the swing. */
export function leafTilt(leaf: Leaf, config: LeafConfig): number {
  return config.tilt * Math.cos(leaf.swayPhase);
}

/** Horizontal advance between sprite columns, as a share of the font size. */
export const LEAF_CHAR_ADVANCE = 0.56;
/** Vertical advance between sprite rows (tight, so strokes join up). */
export const LEAF_LINE_ADVANCE = 0.66;

const MAX_SPRITE_EXTENT = Math.max(
  ...LEAF_SPRITES.flat().map(frame =>
    Math.max(
      frame.length * LEAF_LINE_ADVANCE,
      Math.max(...frame.map(row => row.length)) * LEAF_CHAR_ADVANCE
    )
  )
);

/**
 * Radius (px) of a circle around the leaf centre that holds every frame at
 * any tilt: a leaf this far past an edge is out of sight.
 */
export function leafRadius(fontSize: number): number {
  return (fontSize * MAX_SPRITE_EXTENT) / 2 + fontSize * 0.5;
}

/** Sprite frame (rows of glyphs) for the leaf's current turning angle. */
export function leafFrame(leaf: Leaf): LeafFrame {
  const frames = LEAF_SPRITES[leaf.sprite] ?? LEAF_SPRITES[0];
  const turn = (((leaf.angle % Math.PI) + Math.PI) % Math.PI) / Math.PI;
  return frames[Math.floor(turn * frames.length) % frames.length];
}

/** Final alpha: own opacity × fade-in (no fade-out: leaves fall out of view). */
export function leafAlpha(leaf: Leaf, config: LeafConfig): number {
  const fadeIn =
    config.fadeInSeconds > 0
      ? Math.min(1, leaf.ageSeconds / config.fadeInSeconds)
      : 1;
  return leaf.opacity * fadeIn;
}

/** The leaf has left the window (below it, or carried past the right edge). */
export function isLeafOutOfView(leaf: Leaf, bounds: LeafBounds): boolean {
  const radius = leafRadius(leaf.fontSize);
  const x = leafX(leaf);
  return leaf.y - radius > bounds.height || x - radius > bounds.width;
}

function stepLeaf(leaf: Leaf, dt: number, config: LeafConfig): Leaf {
  const swayPhase = leaf.swayPhase + leaf.swayFrequency * dt;
  // Leaves slow at the ends of each swing and drop through the middle.
  const swing = Math.cos(swayPhase);
  const fall =
    leaf.fallSpeed *
    (config.swayAmplitude[1] > 0 ? 0.7 + 0.3 * swing * swing : 1);
  // Rocking leaves turn back and forth with the swing; spinners keep turning.
  const angle =
    leaf.spin !== 0
      ? leaf.angle + leaf.spin * dt
      : leaf.angle + 0.9 * leaf.swayFrequency * Math.sin(swayPhase) * dt;
  return {
    ...leaf,
    baseX: leaf.baseX + config.breeze * dt,
    y: leaf.y + fall * dt,
    swayPhase,
    angle,
    ageSeconds: leaf.ageSeconds + dt
  };
}

/** Longest step simulated at once (a hidden or stalled tab skips ahead). */
const MAX_STEP_SECONDS = 0.1;

/** Advances the simulation by `dt` seconds. */
export function stepLeafSimulation(
  simulation: LeafSimulation,
  dtSeconds: number,
  bounds: LeafBounds,
  config: LeafConfig = LEAF_CONFIG,
  random: RandomSource = Math.random
): LeafSimulation {
  const dt = Math.min(Math.max(0, dtSeconds), MAX_STEP_SECONDS);
  // Turned off or not, every leaf in the air keeps falling at its speed.
  const leaves = simulation.leaves
    .map(leaf => stepLeaf(leaf, dt, config))
    .filter(leaf => !isLeafOutOfView(leaf, bounds));

  let { spawnCredit, nextId } = simulation;
  const activeSeconds = simulation.isSpawning
    ? simulation.activeSeconds + dt
    : simulation.activeSeconds;
  if (simulation.isSpawning && bounds.width > 0 && bounds.height > 0) {
    spawnCredit += spawnRate(activeSeconds, config) * dt;
    while (spawnCredit >= 1) {
      spawnCredit -= 1;
      if (leaves.length < config.maxLeaves) {
        leaves.push(createLeaf(nextId, bounds, config, random));
        nextId += 1;
      }
    }
  }

  return {
    leaves,
    isSpawning: simulation.isSpawning,
    activeSeconds,
    spawnCredit,
    nextId
  };
}

/** Off and the last leaf has left the window: the render loop can stop. */
export function isLeafSimulationIdle(simulation: LeafSimulation): boolean {
  return !simulation.isSpawning && simulation.leaves.length === 0;
}
