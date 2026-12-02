import { describe, expect, it } from 'vitest';
import {
  ROW_STEPS,
  dropAnchor,
  idRange,
  stepAnchor,
  wikiLinkTo
} from './row-order';

const IDS = ['a', 'b', 'c', 'd'];

describe('stepAnchor', () => {
  it('moves a row before the previous row or after the next one', () => {
    expect(stepAnchor(IDS, 'c', ROW_STEPS.up)).toEqual({
      noteId: 'b',
      placement: 'before'
    });
    expect(stepAnchor(IDS, 'b', ROW_STEPS.down)).toEqual({
      noteId: 'c',
      placement: 'after'
    });
  });

  it('stops at both ends and for unknown rows', () => {
    expect(stepAnchor(IDS, 'a', ROW_STEPS.up)).toBeNull();
    expect(stepAnchor(IDS, 'd', ROW_STEPS.down)).toBeNull();
    expect(stepAnchor(IDS, 'x', ROW_STEPS.down)).toBeNull();
  });
});

describe('dropAnchor', () => {
  it('keeps a drop that changes the order', () => {
    expect(dropAnchor(IDS, 'a', { noteId: 'c', placement: 'after' })).toEqual({
      noteId: 'c',
      placement: 'after'
    });
    expect(dropAnchor(IDS, 'd', { noteId: 'a', placement: 'before' })).toEqual({
      noteId: 'a',
      placement: 'before'
    });
  });

  it('drops a no-op: on itself or on the slot it already holds', () => {
    expect(
      dropAnchor(IDS, 'b', { noteId: 'b', placement: 'after' })
    ).toBeNull();
    expect(
      dropAnchor(IDS, 'b', { noteId: 'a', placement: 'after' })
    ).toBeNull();
    expect(
      dropAnchor(IDS, 'b', { noteId: 'c', placement: 'before' })
    ).toBeNull();
    expect(
      dropAnchor(IDS, 'x', { noteId: 'a', placement: 'after' })
    ).toBeNull();
  });
});

describe('idRange', () => {
  it('lists the ids between two rows in either direction', () => {
    expect(idRange(IDS, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(idRange(IDS, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(idRange(IDS, 'x', 'c')).toEqual(['c']);
    expect(idRange(IDS, 'a', 'x')).toEqual([]);
  });
});

describe('wikiLinkTo', () => {
  it('builds the wiki link of a title', () => {
    expect(wikiLinkTo('Weekly review')).toBe('[[Weekly review]]');
  });
});
