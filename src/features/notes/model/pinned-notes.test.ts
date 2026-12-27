import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import { selectPinnedNotes } from './pinned-notes';

function note(
  id: string,
  pinnedAt: number | null,
  options: Partial<NoteSummaryDto> = {}
): NoteSummaryDto {
  return {
    id,
    title: id,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    parentId: null,
    databaseId: null,
    position: 0,
    pinnedAt,
    icon: null,
    iconColor: null,
    ...options
  };
}

const GROUPS = [{ id: 'work', name: 'Work', position: 0 }];

function ids(entries: ReadonlyArray<{ note: NoteSummaryDto }>): string[] {
  return entries.map(entry => entry.note.id);
}

describe('selectPinnedNotes', () => {
  it('lists only pinned notes, oldest pin first so new pins go last', () => {
    const pinned = selectPinnedNotes(
      [note('c', 300), note('free', null), note('a', 100), note('b', 200)],
      GROUPS
    );
    expect(ids(pinned)).toEqual(['a', 'b', 'c']);
  });

  it('ignores updates and breaks equal pin times by id', () => {
    const pinned = selectPinnedNotes(
      [
        note('z', 50, { updatedAt: 999 }),
        note('y', 50),
        note('x', 10, { updatedAt: 1 })
      ],
      GROUPS
    );
    expect(ids(pinned)).toEqual(['x', 'y', 'z']);
  });

  it('has no cap', () => {
    const notes = Array.from({ length: 25 }, (_, index) =>
      note(`note-${index}`, index)
    );
    expect(selectPinnedNotes(notes, GROUPS)).toHaveLength(25);
  });

  it('lists sub-notes, grouped notes and database rows with their hints', () => {
    const host = note('host', null, { title: 'Projects', groupId: 'work' });
    const pinned = selectPinnedNotes(
      [
        host,
        note('child', 1, { parentId: 'host' }),
        note('meeting', 2, { groupId: 'work' }),
        note('row', 3, { parentId: 'host', databaseId: 'db' })
      ],
      GROUPS
    );
    expect(pinned.map(entry => [entry.note.id, entry.hint])).toEqual([
      ['child', 'Projects'],
      ['meeting', 'Work'],
      ['row', 'Projects']
    ]);
  });

  it('is empty when nothing is pinned', () => {
    expect(selectPinnedNotes([note('a', null)], GROUPS)).toEqual([]);
    expect(selectPinnedNotes([], GROUPS)).toEqual([]);
  });
});
