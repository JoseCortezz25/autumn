import { describe, expect, it } from 'vitest';
import { buildNoteSections, sortNotesByRecency } from './note-sections';
import type { NoteSummaryDto } from '../api/note.contracts';

function note(
  id: string,
  updatedAt: number,
  groupId: string | null = null
): NoteSummaryDto {
  return { id, title: id, groupId, version: 1, createdAt: 0, updatedAt };
}

const groups = [
  { id: 'g2', name: 'Home', position: 1 },
  { id: 'g1', name: 'Work', position: 0 }
];

describe('buildNoteSections', () => {
  it('orders groups by position and ends with ungrouped', () => {
    const sections = buildNoteSections([], groups);
    expect(sections.map(section => section.key)).toEqual([
      'g1',
      'g2',
      'ungrouped'
    ]);
  });

  it('places notes in their group, newest first', () => {
    const sections = buildNoteSections(
      [
        note('a', 1, 'g1'),
        note('b', 3, 'g1'),
        note('c', 2),
        note('d', 5, 'g2')
      ],
      groups
    );
    expect(sections[0].notes.map(n => n.id)).toEqual(['b', 'a']);
    expect(sections[1].notes.map(n => n.id)).toEqual(['d']);
    expect(sections[2].notes.map(n => n.id)).toEqual(['c']);
  });

  it('treats notes of unknown groups as ungrouped', () => {
    const sections = buildNoteSections([note('x', 1, 'missing')], groups);
    expect(sections[2].notes.map(n => n.id)).toEqual(['x']);
  });
});

describe('sortNotesByRecency', () => {
  it('breaks ties by id and does not mutate input', () => {
    const input = [note('b', 1), note('a', 1), note('c', 2)];
    expect(sortNotesByRecency(input).map(n => n.id)).toEqual(['c', 'a', 'b']);
    expect(input.map(n => n.id)).toEqual(['b', 'a', 'c']);
  });
});
