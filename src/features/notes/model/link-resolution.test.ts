import { describe, expect, it } from 'vitest';
import { LINK_STATES, buildLinkTitleIndex } from './link-resolution';

describe('buildLinkTitleIndex', () => {
  const index = buildLinkTitleIndex([
    { id: 'b', title: 'Ideas', createdAt: 20 },
    { id: 'a', title: 'ideas', createdAt: 10 },
    { id: 'c', title: 'Plan', createdAt: 5 },
    { id: 'd', title: 'A|B', createdAt: 1 }
  ]);

  it('resolves case-insensitively to the oldest note', () => {
    expect(index.resolve('  IDEAS ')).toEqual({
      state: LINK_STATES.ambiguous,
      noteId: 'a',
      matchCount: 2
    });
    expect(index.resolve('plan')).toEqual({
      state: LINK_STATES.resolved,
      noteId: 'c',
      matchCount: 1
    });
    expect(index.resolve('Nothing').state).toBe(LINK_STATES.unresolved);
  });

  it('lists one linkable title per key', () => {
    expect(index.titles.map(entry => entry.id)).toEqual(['a', 'c']);
  });
});
