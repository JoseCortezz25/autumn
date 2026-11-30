import { describe, expect, it } from 'vitest';
import { insertionIndex, placeColumnId } from './column-order';

describe('placeColumnId', () => {
  it('places a column right before or after another one', () => {
    expect(placeColumnId(['a', 'b', 'c', 'd'], 'd', 'b', 'before')).toEqual([
      'a',
      'd',
      'b',
      'c'
    ]);
    expect(placeColumnId(['a', 'b', 'c', 'd'], 'a', 'c', 'after')).toEqual([
      'b',
      'c',
      'a',
      'd'
    ]);
  });

  it('moves across columns in between (hidden ones stay in place)', () => {
    // Shown: a, c. Hidden: b. Moving c up past a keeps b after a.
    expect(placeColumnId(['a', 'b', 'c'], 'c', 'a', 'before')).toEqual([
      'c',
      'a',
      'b'
    ]);
  });

  it('returns null when nothing changes or an id is unknown', () => {
    expect(placeColumnId(['a', 'b'], 'a', 'b', 'before')).toBeNull();
    expect(placeColumnId(['a', 'b'], 'b', 'a', 'after')).toBeNull();
    expect(placeColumnId(['a', 'b'], 'a', 'a', 'after')).toBeNull();
    expect(placeColumnId(['a', 'b'], 'z', 'a', 'before')).toBeNull();
    expect(placeColumnId(['a', 'b'], 'a', 'z', 'before')).toBeNull();
  });
});

describe('insertionIndex', () => {
  it('is the column index on the left and the next index on the right', () => {
    expect(insertionIndex(['a', 'b', 'c'], 'b', 'left')).toBe(1);
    expect(insertionIndex(['a', 'b', 'c'], 'b', 'right')).toBe(2);
    expect(insertionIndex(['a', 'b', 'c'], 'c', 'right')).toBe(3);
    expect(insertionIndex(['a', 'b', 'c'], 'z', 'left')).toBe(3);
  });
});
