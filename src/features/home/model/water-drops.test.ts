import { describe, expect, it } from 'vitest';
import {
  DROP_KINDS,
  applyDrop,
  cosineFalloff,
  createDrop,
  pickDropKind
} from './water-drops';
import type { DropKind } from './water-drops';
import { createWaterField } from './water-field';

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function dropField(kind: DropKind, seed = 7) {
  const field = createWaterField(64, 40, 15 / 9);
  applyDrop(field, 32, 20, createDrop(kind, seeded(seed)), 15 / 9);
  return field.current;
}

describe('drop figures', () => {
  it('never repeats the previous kind', () => {
    const random = seeded(1);
    let previous: DropKind | null = null;
    const seen = new Set<DropKind>();
    for (let i = 0; i < 200; i += 1) {
      const kind = pickDropKind(previous, random);
      expect(kind).not.toBe(previous);
      seen.add(kind);
      previous = kind;
    }
    expect(seen.size).toBe(Object.keys(DROP_KINDS).length);
  });

  it('produces distinct initial fields for every kind', () => {
    const kinds = Object.values(DROP_KINDS);
    const fields = kinds.map(kind => dropField(kind));
    for (const field of fields) {
      expect(field.some(value => value < 0)).toBe(true);
    }
    for (let i = 0; i < fields.length; i += 1) {
      for (let j = i + 1; j < fields.length; j += 1) {
        let difference = 0;
        for (let k = 0; k < fields[i].length; k += 1) {
          difference += (fields[i][k] - fields[j][k]) ** 2;
        }
        expect(difference, `${kinds[i]} vs ${kinds[j]}`).toBeGreaterThan(0.5);
      }
    }
  });

  it('randomizes size and placement between presses of one kind', () => {
    const a = dropField(DROP_KINDS.cluster, 1);
    const b = dropField(DROP_KINDS.cluster, 2);
    expect(a.some((value, index) => value !== b[index])).toBe(true);
  });

  it('a ring leaves its centre undisturbed', () => {
    const field = dropField(DROP_KINDS.ring);
    expect(field[20 * 64 + 32]).toBe(0);
  });

  it('stays inside the field and clamps stacked heights', () => {
    const field = createWaterField(20, 12, 1);
    for (let i = 0; i < 10; i += 1) {
      applyDrop(field, 0, 0, createDrop(DROP_KINDS.heavy, seeded(i)), 1);
    }
    expect(Math.min(...field.current)).toBeGreaterThanOrEqual(-2.5);
    // Border cells stay pinned.
    expect(field.current[0]).toBe(0);
  });

  it('uses a raised-cosine falloff', () => {
    expect(cosineFalloff(0)).toBe(1);
    expect(cosineFalloff(0.5)).toBeCloseTo(0.5);
    expect(cosineFalloff(1)).toBe(0);
    expect(cosineFalloff(3)).toBe(0);
  });
});
