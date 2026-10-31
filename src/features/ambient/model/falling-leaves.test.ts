import { describe, expect, it } from 'vitest';
import {
  LEAF_CONFIG,
  LEAF_SPRITES,
  REDUCED_LEAF_CONFIG,
  createLeaf,
  createLeafSimulation,
  isLeafSimulationIdle,
  leafAlpha,
  leafFrame,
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
    let simulation: LeafSimulation = {
      ...createLeafSimulation(),
      leaves: [leaf],
      presence: 1,
      isSpawning: false
    };
    // Keep it alive: presence would otherwise fade.
    simulation = { ...simulation, isSpawning: true, spawnCredit: -1e9 };
    const xs: number[] = [];
    const frames = new Set<string>();
    for (let i = 0; i < 600; i += 1) {
      simulation = stepLeafSimulation(simulation, FRAME, BOUNDS);
      xs.push(leafX(simulation.leaves[0]));
      frames.add(leafFrame(simulation.leaves[0]));
    }
    const moved = simulation.leaves[0].y - leaf.y;
    expect(moved).toBeGreaterThan(LEAF_CONFIG.fallSpeed[0] * 10 * 0.5);
    expect(moved).toBeLessThan(LEAF_CONFIG.fallSpeed[1] * 10 * 1.3);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10);
    expect(frames.size).toBeGreaterThan(1);
  });

  it('removes leaves once they leave the bottom edge', () => {
    const leaf = {
      ...createLeaf(1, BOUNDS, LEAF_CONFIG, seeded(1)),
      y: BOUNDS.height + 40
    };
    const next = stepLeafSimulation(
      { ...createLeafSimulation(), leaves: [leaf], presence: 1 },
      FRAME,
      BOUNDS
    );
    expect(next.leaves).toHaveLength(0);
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

  it('every sprite has 2–4 frames of small multi-character art', () => {
    for (const frames of LEAF_SPRITES) {
      expect(frames.length).toBeGreaterThanOrEqual(2);
      expect(frames.length).toBeLessThanOrEqual(4);
      expect(frames.every(frame => frame.length <= 4)).toBe(true);
    }
  });
});

describe('turning off', () => {
  it('stops spawning, fades existing leaves out, then goes idle', () => {
    const on = run(setLeavesActive(createLeafSimulation(), true), 30);
    expect(on.leaves.length).toBeGreaterThan(0);
    expect(isLeafSimulationIdle(on)).toBe(false);
    const off = setLeavesActive(on, false);
    const half = run(off, LEAF_CONFIG.fadeOutSeconds / 2);
    expect(half.leaves.length).toBeGreaterThan(0);
    expect(half.leaves.length).toBeLessThanOrEqual(on.leaves.length);
    expect(half.presence).toBeGreaterThan(0.3);
    expect(half.presence).toBeLessThan(0.7);
    expect(isLeafSimulationIdle(half)).toBe(false);
    const leaf = half.leaves[0];
    expect(leafAlpha(leaf, half.presence, LEAF_CONFIG)).toBeLessThan(
      leafAlpha(leaf, 1, LEAF_CONFIG)
    );
    const done = run(half, LEAF_CONFIG.fadeOutSeconds);
    expect(done.presence).toBe(0);
    expect(done.leaves).toHaveLength(0);
    expect(isLeafSimulationIdle(done)).toBe(true);
  });

  it('turning on again mid-fade resumes spawning and keeps the leaves', () => {
    const on = run(setLeavesActive(createLeafSimulation(), true), 30);
    const fading = run(setLeavesActive(on, false), 1);
    const again = setLeavesActive(fading, true);
    expect(again.isSpawning).toBe(true);
    expect(again.leaves).toBe(fading.leaves);
    const later = run(again, 2);
    expect(later.presence).toBe(1);
    expect(Math.max(...later.leaves.map(l => l.id))).toBeGreaterThan(
      Math.max(...fading.leaves.map(l => l.id))
    );
  });

  it('is idempotent', () => {
    const simulation = createLeafSimulation();
    expect(setLeavesActive(simulation, false)).toBe(simulation);
  });
});
