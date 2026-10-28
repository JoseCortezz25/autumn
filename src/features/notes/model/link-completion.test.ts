import { describe, expect, it } from 'vitest';
import { rankTitleCompletions } from './link-completion';

const titles = [
  'Project roadmap',
  'Roadmap',
  'Old roadmap notes',
  'Meeting notes',
  'Reading list',
  'Groceries'
];

function rank(query: string, limit?: number): string[] {
  return rankTitleCompletions(titles, query, title => title, limit);
}

describe('rankTitleCompletions', () => {
  it('orders exact, prefix, word-prefix, substring, then subsequence', () => {
    expect(rank('roadmap')).toEqual([
      'Roadmap',
      'Old roadmap notes',
      'Project roadmap'
    ]);
    expect(rank('ROAD')).toEqual([
      'Roadmap',
      'Old roadmap notes',
      'Project roadmap'
    ]);
    expect(rank('notes')).toEqual(['Meeting notes', 'Old roadmap notes']);
    expect(rank('rdlst')).toEqual(['Reading list']);
  });

  it('lists everything alphabetically for an empty query and honours the limit', () => {
    expect(rank('')).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
    expect(rank('', 2)).toHaveLength(2);
    expect(rank('zzz')).toEqual([]);
  });
});
