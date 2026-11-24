import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import {
  MAX_RECENT_NOTES,
  MAX_STORED_OPEN_TIMES,
  capNoteOpenTimes,
  keepOpenTimesOfNotes,
  newlyVisibleNoteIds,
  noteRecency,
  recordNoteOpens,
  selectRecentNotes
} from './recent-notes';
import type { NoteOpenTimes } from './recent-notes';

function note(
  id: string,
  updatedAt: number,
  options: {
    title?: string;
    groupId?: string | null;
    parentId?: string | null;
    databaseId?: string | null;
    kind?: NoteSummaryDto['kind'];
    pinnedAt?: number | null;
  } = {}
): NoteSummaryDto {
  return {
    kind: options.kind ?? 'page',
    id,
    title: options.title ?? id,
    groupId: options.groupId ?? null,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: options.parentId ?? null,
    databaseId: options.databaseId ?? null,
    position: 0,
    pinnedAt: options.pinnedAt ?? null
  };
}

const GROUPS = [
  { id: 'work', name: 'Work', position: 0 },
  { id: 'home', name: 'Home', position: 1 }
];

function opens(entries: Record<string, number>): NoteOpenTimes {
  return new Map(Object.entries(entries));
}

function ids(notes: ReadonlyArray<{ note: NoteSummaryDto }>): string[] {
  return notes.map(entry => entry.note.id);
}

describe('noteRecency', () => {
  it('is the newer of the last open and the last update', () => {
    const times = opens({ opened: 500 });
    expect(noteRecency(note('opened', 100), times)).toBe(500);
    expect(noteRecency(note('opened', 900), times)).toBe(900);
    expect(noteRecency(note('never-opened', 300), times)).toBe(300);
  });
});

describe('selectRecentNotes', () => {
  it('merges open times with updates and sorts newest first', () => {
    const recent = selectRecentNotes(
      [note('a', 100), note('b', 400), note('c', 200), note('d', 50)],
      opens({ a: 300, d: 1000 }),
      GROUPS
    );
    expect(ids(recent)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('breaks ties by the last update, then by id', () => {
    const recent = selectRecentNotes(
      [note('z', 100), note('y', 200), note('x', 200)],
      opens({ z: 200 }),
      GROUPS
    );
    expect(ids(recent)).toEqual(['x', 'y', 'z']);
  });

  it(`shows at most ${MAX_RECENT_NOTES} notes`, () => {
    const notes = Array.from({ length: 15 }, (_, index) =>
      note(`note-${index}`, index)
    );
    const recent = selectRecentNotes(notes, new Map(), GROUPS);
    expect(recent).toHaveLength(MAX_RECENT_NOTES);
    expect(recent[0].note.id).toBe('note-14');
    expect(recent[9].note.id).toBe('note-5');
  });

  it('skips open times of notes missing from the list', () => {
    const recent = selectRecentNotes(
      [note('kept', 10)],
      opens({ deleted: 9999, kept: 20 }),
      GROUPS
    );
    expect(ids(recent)).toEqual(['kept']);
  });

  it('lists sub-notes and meetings but not database rows', () => {
    const recent = selectRecentNotes(
      [
        note('parent', 1),
        note('child', 2, { parentId: 'parent' }),
        note('meeting', 3, { kind: 'meeting' }),
        note('row', 4, { parentId: 'parent', databaseId: 'db' })
      ],
      new Map(),
      GROUPS
    );
    expect(ids(recent)).toEqual(['meeting', 'child', 'parent']);
  });

  it('leaves out pinned notes and fills the limit with the next ones', () => {
    const recent = selectRecentNotes(
      [
        note('pinned', 30, { pinnedAt: 1 }),
        note('newer', 20),
        note('older', 10)
      ],
      opens({ pinned: 99 }),
      GROUPS,
      2
    );
    expect(ids(recent)).toEqual(['newer', 'older']);
  });

  it('is empty when there are no notes', () => {
    expect(selectRecentNotes([], opens({ gone: 5 }), GROUPS)).toEqual([]);
  });

  it('gives each note its location hint', () => {
    const recent = selectRecentNotes(
      [
        note('parent', 1, { title: 'Projects', groupId: 'work' }),
        note('child', 2, { title: 'Ideas', parentId: 'parent' })
      ],
      new Map(),
      GROUPS
    );
    expect(recent.map(entry => entry.hint)).toEqual(['Projects', 'Work']);
  });
});

describe('newlyVisibleNoteIds', () => {
  it('is every visible note on the first look (a restored session)', () => {
    expect(newlyVisibleNoteIds(new Set(), ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('is only the note that replaced another in a pane', () => {
    expect(newlyVisibleNoteIds(new Set(['a']), ['b'])).toEqual(['b']);
  });

  it('skips notes that stay on screen (a split opens next to one)', () => {
    expect(newlyVisibleNoteIds(new Set(['a']), ['a', 'b'])).toEqual(['b']);
    expect(newlyVisibleNoteIds(new Set(['a', 'b']), ['b', 'a'])).toEqual([]);
  });

  it('is empty at Home and never repeats an id', () => {
    expect(newlyVisibleNoteIds(new Set(['a']), [])).toEqual([]);
    expect(newlyVisibleNoteIds(new Set(), ['a', 'a'])).toEqual(['a']);
  });
});

describe('recordNoteOpens', () => {
  it('stamps every opened note with the given time', () => {
    const next = recordNoteOpens(opens({ a: 1, b: 2 }), ['b', 'c'], 50);
    expect(Object.fromEntries(next)).toEqual({ a: 1, b: 50, c: 50 });
  });

  it('returns the same map when nothing was opened', () => {
    const times = opens({ a: 1 });
    expect(recordNoteOpens(times, [], 50)).toBe(times);
  });

  it(`keeps only the newest ${MAX_STORED_OPEN_TIMES} open times`, () => {
    const full = new Map(
      Array.from(
        { length: MAX_STORED_OPEN_TIMES },
        (_, index) => [`note-${index}`, index + 1] as const
      )
    );
    const next = recordNoteOpens(full, ['fresh'], 1000);
    expect(next.size).toBe(MAX_STORED_OPEN_TIMES);
    expect(next.get('fresh')).toBe(1000);
    expect(next.has('note-0')).toBe(false);
    expect(next.has('note-1')).toBe(true);
  });
});

describe('capNoteOpenTimes', () => {
  it('drops the oldest entries beyond the limit', () => {
    const capped = capNoteOpenTimes(opens({ a: 3, b: 1, c: 2 }), 2);
    expect(Object.fromEntries(capped)).toEqual({ a: 3, c: 2 });
  });

  it('returns the same map within the limit', () => {
    const times = opens({ a: 1 });
    expect(capNoteOpenTimes(times, 2)).toBe(times);
  });
});

describe('keepOpenTimesOfNotes', () => {
  it('drops ids of notes that no longer exist or cannot be listed', () => {
    const kept = keepOpenTimesOfNotes(opens({ alive: 1, deleted: 2, row: 3 }), [
      note('alive', 0),
      note('row', 0, { databaseId: 'db' })
    ]);
    expect(Object.fromEntries(kept)).toEqual({ alive: 1 });
  });

  it('returns the same map when every id still exists', () => {
    const times = opens({ alive: 1 });
    expect(keepOpenTimesOfNotes(times, [note('alive', 0)])).toBe(times);
  });
});
