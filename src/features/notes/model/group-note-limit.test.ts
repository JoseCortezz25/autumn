import { describe, expect, it } from 'vitest';
import { GROUP_NOTE_LIMIT, limitGroupRoots } from './group-note-limit';

function roots(count: number): Array<{ id: string }> {
  return Array.from({ length: count }, (_, index) => ({
    id: `note-${index + 1}`
  }));
}

function ids(list: ReadonlyArray<{ id: string }>): string[] {
  return list.map(root => root.id);
}

describe('limitGroupRoots', () => {
  it('limits a group to seven top-level notes', () => {
    expect(GROUP_NOTE_LIMIT).toBe(7);
  });

  it('shows every root and no toggle at the limit', () => {
    const result = limitGroupRoots(roots(7), false, null);
    expect(ids(result.visibleRoots)).toEqual(ids(roots(7)));
    expect(result.hasToggle).toBe(false);
  });

  it('shows the first seven roots and a toggle past the limit', () => {
    const result = limitGroupRoots(roots(8), false, null);
    expect(ids(result.visibleRoots)).toEqual(ids(roots(7)));
    expect(result.hasToggle).toBe(true);
  });

  it('shows every root of an expanded group and keeps the toggle', () => {
    const result = limitGroupRoots(roots(10), true, null);
    expect(ids(result.visibleRoots)).toEqual(ids(roots(10)));
    expect(result.hasToggle).toBe(true);
  });

  it('keeps a root beyond the limit visible in its own position', () => {
    const result = limitGroupRoots(roots(10), false, 'note-9');
    expect(ids(result.visibleRoots)).toEqual([...ids(roots(7)), 'note-9']);
    expect(result.hasToggle).toBe(true);
  });

  it('adds nothing when the kept root is already within the limit', () => {
    const result = limitGroupRoots(roots(10), false, 'note-3');
    expect(ids(result.visibleRoots)).toEqual(ids(roots(7)));
  });

  it('ignores a kept id that is not one of the roots', () => {
    const result = limitGroupRoots(roots(9), false, 'elsewhere');
    expect(ids(result.visibleRoots)).toEqual(ids(roots(7)));
  });

  it('keeps the original order of the roots', () => {
    const list = [{ id: 'b' }, { id: 'a' }, ...roots(6), { id: 'z' }];
    const result = limitGroupRoots(list, false, 'z');
    expect(ids(result.visibleRoots)).toEqual(['b', 'a', ...ids(roots(5)), 'z']);
  });
});
