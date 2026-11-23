import { describe, expect, it } from 'vitest';
import { isReorderNoOp, placementFromPointer } from './note-order';

const siblings = ['a', 'b', 'c'];

describe('placementFromPointer', () => {
  it('splits the row at its vertical middle', () => {
    expect(placementFromPointer(104, 100, 30)).toBe('before');
    expect(placementFromPointer(115, 100, 30)).toBe('after');
    expect(placementFromPointer(129, 100, 30)).toBe('after');
  });
});

describe('isReorderNoOp', () => {
  it('ignores dropping a note on itself or on the slot it already holds', () => {
    expect(
      isReorderNoOp(siblings, 'b', { anchorNoteId: 'b', placement: 'after' })
    ).toBe(true);
    expect(
      isReorderNoOp(siblings, 'a', { anchorNoteId: 'b', placement: 'before' })
    ).toBe(true);
    expect(
      isReorderNoOp(siblings, 'c', { anchorNoteId: 'b', placement: 'after' })
    ).toBe(true);
  });

  it('accepts real moves, including from another section', () => {
    expect(
      isReorderNoOp(siblings, 'a', { anchorNoteId: 'b', placement: 'after' })
    ).toBe(false);
    expect(
      isReorderNoOp(siblings, 'c', { anchorNoteId: 'a', placement: 'before' })
    ).toBe(false);
    expect(
      isReorderNoOp(siblings, 'x', { anchorNoteId: 'a', placement: 'before' })
    ).toBe(false);
  });
});
