import { describe, expect, it } from 'vitest';
import {
  LEAF_CONFIG,
  LEAF_SPRITES,
  REDUCED_LEAF_CONFIG,
  createLeaf,
  createLeafSimulation,
  isLeafOutOfView,
  isLeafSimulationIdle,
  leafAlpha,
  leafFrame,
  leafGlyphWeight,
  leafRadius,
  leafX,
  setLeavesActive,
  spawnRate,
  stepLeafSimulation
} from './falling-leaves';
import type {
  LeafConfig,
  LeafSimulation,
  RandomSource
} from './falling-leaves';

const BOUNDS = { width: 1200, height: 800 };
const FRAME = 1 / 60;

/** Deterministic PRNG (mulberry32). */
function seeded(seed: number): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function run(
  simulation: LeafSimulation,
  seconds: number,
  config: LeafConfig = LEAF_CONFIG,
  random: RandomSource = seeded(7)
): LeafSimulation {
  let next = simulation;
  for (let t = 0; t < seconds; t += FRAME) {
    next = stepLeafSimulation(next, FRAME, BOUNDS, config, random);
  }
  return next;
}

describe('spawn schedule', () => {
  it('starts as a slow trickle and ramps up gradually', () => {
    expect(spawnRate(0, LEAF_CONFIG)).toBeCloseTo(
      LEAF_CONFIG.spawnPerSecond * LEAF_CONFIG.initialRateShare
    );
    expect(spawnRate(LEAF_CONFIG.rampSeconds, LEAF_CONFIG)).toBeCloseTo(
      LEAF_CONFIG.spawnPerSecond
    );
    expect(spawnRate(2, LEAF_CONFIG)).toBeLessThan(spawnRate(5, LEAF_CONFIG));
  });

  it('shows the first leaf within about a second, never a burst', () => {
    const on = setLeavesActive(createLeafSimulation(), true);
    expect(run(on, 0.2).leaves.length).toBe(0);
    expect(run(on, 1.5).leaves.length).toBe(1);
    expect(run(on, 3).leaves.length).toBeLessThanOrEqual(3);
  });

  it('never exceeds the leaf cap', () => {
    const on = setLeavesActive(createLeafSimulation(), true);
    const after = run(on, 120);
    expect(after.leaves.length).toBeGreaterThan(5);
    expect(after.leaves.length).toBeLessThanOrEqual(LEAF_CONFIG.maxLeaves);
  });

  it('spawns nothing while off', () => {
    expect(run(createLeafSimulation(), 5).leaves).toHaveLength(0);
  });
});

describe('physics', () => {
  it('falls slowly, sways side to side and turns through its frames', () => {
    const random = seeded(3);
    const leaf = createLeaf(1, BOUNDS, LEAF_CONFIG, random);
    // Spawning on but with no credit: only this leaf exists.
    let simulation: LeafSimulation = {
      ...createLeafSimulation(),
      leaves: [leaf],
      isSpawning: true,
      spawnCredit: -1e9
    };
    const xs: number[] = [];
    const frames = new Set<string>();
    for (let i = 0; i < 600; i += 1) {
      simulation = stepLeafSimulation(simulation, FRAME, BOUNDS);
      xs.push(leafX(simulation.leaves[0]));
      frames.add(leafFrame(simulation.leaves[0]).join('\n'));
    }
    const moved = simulation.leaves[0].y - leaf.y;
    expect(moved).toBeGreaterThan(LEAF_CONFIG.fallSpeed[0] * 10 * 0.5);
    expect(moved).toBeLessThan(LEAF_CONFIG.fallSpeed[1] * 10 * 1.3);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10);
    expect(frames.size).toBeGreaterThan(1);
  });

  it('removes leaves once they leave the bottom edge', () => {
    const base = createLeaf(1, BOUNDS, LEAF_CONFIG, seeded(1));
    const radius = leafRadius(base.fontSize);
    const visible = { ...base, y: BOUNDS.height + radius - 20 };
    const gone = { ...base, y: BOUNDS.height + radius + 1 };
    expect(isLeafOutOfView(visible, BOUNDS)).toBe(false);
    const next = stepLeafSimulation(
      { ...createLeafSimulation(), leaves: [gone] },
      FRAME,
      BOUNDS
    );
    expect(next.leaves).toHaveLength(0);
  });

  it('spawns above the window, fully out of sight', () => {
    const random = seeded(5);
    for (let i = 0; i < 50; i += 1) {
      const leaf = createLeaf(i, BOUNDS, LEAF_CONFIG, random);
      expect(leaf.y + leafRadius(leaf.fontSize)).toBeLessThanOrEqual(0);
    }
  });

  it('reduced motion: no sway, no spin, fewer and slower leaves', () => {
    const leaf = createLeaf(1, BOUNDS, REDUCED_LEAF_CONFIG, seeded(9));
    expect(leaf.swayAmplitude).toBe(0);
    expect(leaf.spin).toBe(0);
    expect(leaf.fallSpeed).toBeLessThanOrEqual(
      REDUCED_LEAF_CONFIG.fallSpeed[1] * 1.2
    );
    const on = setLeavesActive(
      createLeafSimulation(),
      true,
      REDUCED_LEAF_CONFIG
    );
    const after = run(on, 200, REDUCED_LEAF_CONFIG);
    expect(after.leaves.length).toBeLessThanOrEqual(
      REDUCED_LEAF_CONFIG.maxLeaves
    );
    const x0 = leafX(after.leaves[0]);
    const later = stepLeafSimulation(after, 0.05, BOUNDS, REDUCED_LEAF_CONFIG);
    const same = later.leaves.find(l => l.id === after.leaves[0].id);
    expect(same && leafX(same)).toBe(x0);
  });
});

describe('sprite frames', () => {
  it('maps the turning angle onto each frame in order', () => {
    const leaf = createLeaf(1, BOUNDS, LEAF_CONFIG, seeded(2));
    const frames = LEAF_SPRITES[leaf.sprite];
    frames.forEach((frame, index) => {
      const angle = ((index + 0.5) / frames.length) * Math.PI;
      expect(leafFrame({ ...leaf, angle })).toBe(frame);
      expect(leafFrame({ ...leaf, angle: angle + Math.PI })).toBe(frame);
      expect(leafFrame({ ...leaf, angle: angle - 2 * Math.PI })).toBe(frame);
    });
  });

  it('has a few species of detailed multi-line leaves', () => {
    expect(LEAF_SPRITES.length).toBeGreaterThanOrEqual(4);
    for (const frames of LEAF_SPRITES) {
      expect(frames.length).toBeGreaterThanOrEqual(4);
      expect(frames.length).toBeLessThanOrEqual(6);
      const [faceOn] = frames;
      expect(faceOn.length).toBeGreaterThanOrEqual(3);
      expect(faceOn.length).toBeLessThanOrEqual(6);
      const width = Math.max(...faceOn.map(row => row.length));
      expect(width).toBeGreaterThanOrEqual(5);
      expect(width).toBeLessThanOrEqual(9);
      // Every leaf has a stem/midrib.
      expect(faceOn.some(row => row.includes('|'))).toBe(true);
    }
  });

  it('rows of a frame share one width centred on the midrib', () => {
    for (const frame of LEAF_SPRITES.flat()) {
      const width = frame[0].length;
      expect(frame.every(row => row.length === width)).toBe(true);
      expect(width % 2).toBe(1);
    }
  });

  it('each species turns through a thin edge-on frame', () => {
    for (const frames of LEAF_SPRITES) {
      expect(
        frames.some(frame => frame.every(row => row.trim().length <= 1))
      ).toBe(true);
    }
  });

  it('draws the midrib heaviest and the dotted back lightest', () => {
    expect(leafGlyphWeight('|')).toBeGreaterThan(leafGlyphWeight('/'));
    expect(leafGlyphWeight('/')).toBeGreaterThan(leafGlyphWeight('<'));
    expect(leafGlyphWeight('<')).toBeGreaterThan(leafGlyphWeight(':'));
  });
});

describe('turning off', () => {
  it('stops spawning; falling leaves keep their speed and opacity', () => {
    const on = run(setLeavesActive(createLeafSimulation(), true), 30);
    expect(on.leaves.length).toBeGreaterThan(0);
    const off = setLeavesActive(on, false);
    const random = seeded(11);
    const later = stepLeafSimulation(off, FRAME, BOUNDS, LEAF_CONFIG, random);
    const twin = stepLeafSimulation(on, FRAME, BOUNDS, LEAF_CONFIG, random);
    for (const leaf of later.leaves) {
      const same = twin.leaves.find(other => other.id === leaf.id);
      expect(same?.y).toBe(leaf.y);
      expect(leafAlpha(leaf, LEAF_CONFIG)).toBe(
        same && leafAlpha(same, LEAF_CONFIG)
      );
    }
    const afterAWhile = run(off, 3);
    expect(Math.max(0, ...afterAWhile.leaves.map(l => l.id))).toBeLessThan(
      on.nextId
    );
    expect(afterAWhile.leaves.length).toBeGreaterThan(0);
    expect(isLeafSimulationIdle(afterAWhile)).toBe(false);
  });

  it('goes idle only once the last leaf has left the window', () => {
    const on = run(setLeavesActive(createLeafSimulation(), true), 30);
    let simulation = setLeavesActive(on, false);
    let seconds = 0;
    while (!isLeafSimulationIdle(simulation) && seconds < 120) {
      expect(simulation.leaves.length).toBeGreaterThan(0);
      simulation = stepLeafSimulation(simulation, FRAME, BOUNDS);
      seconds += FRAME;
    }
    expect(simulation.leaves).toHaveLength(0);
    expect(isLeafSimulationIdle(simulation)).toBe(true);
    // Slowest leaf: the window height plus its size at the slowest speed.
    expect(seconds).toBeGreaterThan(1);
    expect(seconds).toBeLessThan(
      (BOUNDS.height + 200) / (LEAF_CONFIG.fallSpeed[0] * 0.8 * 0.7) + 1
    );
  });

  it('turning on again while leaves fall out resumes spawning', () => {
    const on = run(setLeavesActive(createLeafSimulation(), true), 30);
    const falling = run(setLeavesActive(on, false), 1);
    const again = setLeavesActive(falling, true);
    expect(again.isSpawning).toBe(true);
    expect(again.leaves).toBe(falling.leaves);
    const later = run(again, 3);
    expect(Math.max(...later.leaves.map(l => l.id))).toBeGreaterThan(
      Math.max(...falling.leaves.map(l => l.id))
    );
  });

  it('is idempotent', () => {
    const simulation = createLeafSimulation();
    expect(setLeavesActive(simulation, false)).toBe(simulation);
  });
});
