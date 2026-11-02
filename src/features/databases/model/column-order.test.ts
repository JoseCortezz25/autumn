import { describe, expect, it } from 'vitest';
import { moveColumnIds } from './column-order';

describe('moveColumnIds', () => {
  it('swaps a column with its neighbour', () => {
    expect(moveColumnIds(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveColumnIds(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
  });

  it('refuses to move past either end or for unknown ids', () => {
    expect(moveColumnIds(['a', 'b'], 'a', -1)).toBeNull();
    expect(moveColumnIds(['a', 'b'], 'b', 1)).toBeNull();
    expect(moveColumnIds(['a', 'b'], 'z', 1)).toBeNull();
  });
});
