import { describe, expect, it } from 'vitest';
import {
  GRAPH_GROUP_COLOR_COUNT,
  groupColorIndex,
  nodeRadius
} from './graph-palette';

describe('groupColorIndex', () => {
  it('is stable and within the palette', () => {
    const id = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
    expect(groupColorIndex(id)).toBe(groupColorIndex(id));
    for (const sample of ['a', 'b', 'group', id]) {
      const index = groupColorIndex(sample);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(GRAPH_GROUP_COLOR_COUNT);
    }
  });

  it('spreads different ids over several slots', () => {
    const slots = new Set(
      Array.from({ length: 40 }, (_, index) => groupColorIndex(`g-${index}`))
    );
    expect(slots.size).toBeGreaterThan(4);
  });
});

describe('nodeRadius', () => {
  it('grows with degree and is capped', () => {
    expect(nodeRadius(0)).toBe(4);
    expect(nodeRadius(4)).toBeGreaterThan(nodeRadius(1));
    expect(nodeRadius(10_000)).toBe(16);
  });
});
