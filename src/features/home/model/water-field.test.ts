import { describe, expect, it } from 'vitest';
import {
  WATER_CONFIG,
  clearWaterField,
  createWaterField,
  fieldEnergy,
  isFieldIdle,
  peakHeight,
  stepWaterField,
  stepsForElapsed
} from './water-field';

function pointDrop(size: number, aspect = 1) {
  const field = createWaterField(size, size, aspect);
  const center = Math.floor(size / 2);
  field.current[center * size + center] = -1;
  return { field, center };
}

const at = (field: ReturnType<typeof createWaterField>, c: number, r: number) =>
  field.current[r * field.columns + c];

describe('water field', () => {
  it('reduces to next = neighbours / 2 − prev with a = b = 0.5', () => {
    const field = createWaterField(5, 5, 1, 0.5);
    field.current[12] = 1;
    field.previous[12] = 0.25;
    const centreDamping = field.damping[12];
    const neighbourDamping = field.damping[13];
    stepWaterField(field);
    // Centre: (0 + 0 + 0 + 0) / 2 − 0.25, then damped.
    expect(field.current[12]).toBeCloseTo(-0.25 * centreDamping, 5);
    // A neighbour receives (1 + 0 + 0 + 0) / 2 − 0, then damped.
    expect(field.current[13]).toBeCloseTo(0.5 * neighbourDamping, 5);
  });

  it('propagates symmetrically from a point drop', () => {
    const { field, center } = pointDrop(41);
    for (let i = 0; i < 25; i += 1) {
      stepWaterField(field);
    }
    for (const d of [3, 7, 11]) {
      const right = at(field, center + d, center);
      expect(at(field, center - d, center)).toBeCloseTo(right, 6);
      expect(at(field, center, center + d)).toBeCloseTo(right, 6);
      expect(at(field, center, center - d)).toBeCloseTo(right, 6);
    }
    // The disturbance has travelled away from the drop.
    expect(Math.abs(at(field, center + 5, center))).toBeGreaterThan(1e-4);
  });

  it('keeps waves circular on tall cells by scaling vertical coupling', () => {
    const aspect = 15 / 9;
    const field = createWaterField(61, 61, aspect);
    expect(field.b).toBeCloseTo(field.a / (aspect * aspect));
    // The front reaches the same screen distance on both axes.
    field.current[30 * 61 + 30] = -1;
    for (let i = 0; i < 18; i += 1) {
      stepWaterField(field);
    }
    const reach = (horizontal: boolean) => {
      for (let d = 29; d > 0; d -= 1) {
        const value = horizontal
          ? at(field, 30 + d, 30)
          : at(field, 30, 30 + d);
        if (Math.abs(value) > 1e-3) {
          return horizontal ? d : d * aspect;
        }
      }
      return 0;
    };
    expect(Math.abs(reach(true) - reach(false))).toBeLessThan(2.5);
  });

  it('loses energy every second with damping and eventually goes idle', () => {
    const { field } = pointDrop(61);
    for (let i = 0; i < 5; i += 1) {
      stepWaterField(field);
    }
    let previous = fieldEnergy(field);
    for (let second = 0; second < 3; second += 1) {
      for (let i = 0; i < WATER_CONFIG.stepHz; i += 1) {
        stepWaterField(field);
      }
      const energy = fieldEnergy(field);
      expect(energy).toBeLessThan(previous);
      previous = energy;
    }
    let peak = 1;
    let steps = 0;
    while (!isFieldIdle(peak) && steps < 2000) {
      peak = stepWaterField(field);
      steps += 1;
    }
    expect(isFieldIdle(peak)).toBe(true);
    expect(steps).toBeLessThan(600); // well under 10 s at 60 Hz
    expect(peakHeight(field)).toBeCloseTo(peak, 6);
    clearWaterField(field);
    expect(fieldEnergy(field)).toBe(0);
  });

  it('absorbs most of the energy at the edges (soft reflection)', () => {
    const size = 41;
    const withSponge = createWaterField(size, size);
    withSponge.current[20 * size + 20] = -1;
    const plain = createWaterField(size, size);
    plain.damping.fill(WATER_CONFIG.damping);
    plain.current[20 * size + 20] = -1;
    for (let i = 0; i < 90; i += 1) {
      stepWaterField(withSponge);
      stepWaterField(plain);
    }
    expect(fieldEnergy(withSponge)).toBeLessThan(fieldEnergy(plain) * 0.6);
  });

  it('runs fixed steps from frame time, carrying remainders and capping', () => {
    const stepMs = 1000 / WATER_CONFIG.stepHz;
    expect(stepsForElapsed(stepMs * 2.5, 0).steps).toBe(2);
    const carried = stepsForElapsed(stepMs * 2.5, 0).carriedMs;
    expect(carried).toBeCloseTo(stepMs / 2);
    expect(stepsForElapsed(stepMs / 2, carried).steps).toBe(1);
    expect(stepsForElapsed(5000, 0)).toEqual({
      steps: WATER_CONFIG.maxStepsPerFrame,
      carriedMs: 0
    });
    expect(stepsForElapsed(-10, 0).steps).toBe(0);
  });
});
