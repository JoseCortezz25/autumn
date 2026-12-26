import { describe, expect, it } from 'vitest';
import {
  buildNoteSections,
  resolveNewNoteGroupId,
  sectionKeyOfNote,
  sortNotesByPosition,
  sortNotesByRecency
} from './note-sections';
import type { NoteSummaryDto } from '../api/note.contracts';

function note(
  id: string,
  updatedAt: number,
  groupId: string | null = null,
  position = 0
): NoteSummaryDto {
  return {
    id,
    title: id,
    groupId,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: null,
    databaseId: null,
    position,
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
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

  it('places notes in their group, in manual order', () => {
    const sections = buildNoteSections(
      [
        note('a', 9, 'g1', 2),
        note('b', 1, 'g1', -1),
        note('c', 5, 'g1', 0),
        note('d', 1, null, 1),
        note('e', 9, null, 3)
      ],
      groups
    );
    expect(sections[0].notes.map(n => n.id)).toEqual(['b', 'c', 'a']);
    expect(sections[2].notes.map(n => n.id)).toEqual(['d', 'e']);
  });

  it('breaks equal positions by recency', () => {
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

describe('sortNotesByPosition', () => {
  it('orders by position, then newest first, then id, without mutating', () => {
    const input = [
      note('b', 1, null, 0),
      note('a', 1, null, 0),
      note('c', 2, null, 0),
      note('d', 9, null, 1)
    ];
    expect(sortNotesByPosition(input).map(n => n.id)).toEqual([
      'c',
      'a',
      'b',
      'd'
    ]);
    expect(input.map(n => n.id)).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('sortNotesByRecency', () => {
  it('breaks ties by id and does not mutate input', () => {
    const input = [note('b', 1), note('a', 1), note('c', 2)];
    expect(sortNotesByRecency(input).map(n => n.id)).toEqual(['c', 'a', 'b']);
    expect(input.map(n => n.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('resolveNewNoteGroupId', () => {
  const notes = [note('a', 1, 'g1'), note('b', 1), note('c', 1, 'gone')];

  it('uses the open note group', () => {
    expect(resolveNewNoteGroupId('a', notes, groups)).toBe('g1');
  });

  it('falls back to ungrouped without an open grouped note', () => {
    expect(resolveNewNoteGroupId(null, notes, groups)).toBeNull();
    expect(resolveNewNoteGroupId('b', notes, groups)).toBeNull();
    expect(resolveNewNoteGroupId('missing', notes, groups)).toBeNull();
    // Its group was deleted a moment ago.
    expect(resolveNewNoteGroupId('c', notes, groups)).toBeNull();
  });
});

describe('sectionKeyOfNote', () => {
  it('matches the section buildNoteSections lists the note in', () => {
    expect(sectionKeyOfNote({ groupId: 'g2' }, groups)).toBe('g2');
    expect(sectionKeyOfNote({ groupId: 'gone' }, groups)).toBe('ungrouped');
    expect(sectionKeyOfNote({ groupId: null }, groups)).toBe('ungrouped');
  });
});
