import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import {
  FRECENCY_HALF_LIFE_MS,
  MAX_RECENT_NOTES,
  MAX_STORED_OPEN_TIMES,
  VISIT_COOLDOWN_MS,
  capNoteOpenTimes,
  decayedOpenScore,
  keepOpenTimesOfNotes,
  newlyVisibleNoteIds,
  noteFrecency,
  recordNoteOpens,
  selectRecentNotes
} from './recent-notes';
import type { NoteOpenStats, NoteOpenTimes } from './recent-notes';

function note(
  id: string,
  updatedAt: number,
  options: {
    title?: string;
    groupId?: string | null;
    parentId?: string | null;
    databaseId?: string | null;
    pinnedAt?: number | null;
  } = {}
): NoteSummaryDto {
  return {
    id,
    title: options.title ?? id,
    groupId: options.groupId ?? null,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: options.parentId ?? null,
    databaseId: options.databaseId ?? null,
    position: 0,
    pinnedAt: options.pinnedAt ?? null,
    icon: null,
    iconColor: null
  };
}

const GROUPS = [
  { id: 'work', name: 'Work', position: 0 },
  { id: 'home', name: 'Home', position: 1 }
];

function stats(
  lastOpenedAt: number,
  score: number = 1,
  openCount: number = Math.max(1, Math.round(score))
): NoteOpenStats {
  return { lastOpenedAt, score, openCount };
}

function opens(entries: Record<string, NoteOpenStats>): NoteOpenTimes {
  return new Map(Object.entries(entries));
}

function ids(notes: ReadonlyArray<{ note: NoteSummaryDto }>): string[] {
  return notes.map(entry => entry.note.id);
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe('decayedOpenScore', () => {
  it('returns the stored score at the exact open timestamp', () => {
    expect(decayedOpenScore(stats(1_000, 4), 1_000)).toBe(4);
  });

  it('halves the score after one half-life', () => {
    expect(
      decayedOpenScore(stats(1_000, 4), 1_000 + FRECENCY_HALF_LIFE_MS)
    ).toBeCloseTo(2, 6);
  });

  it('does not grow when the clock moves backwards', () => {
    expect(decayedOpenScore(stats(5_000, 3), 1_000)).toBe(3);
  });
});

describe('noteFrecency', () => {
  it('returns 0 for a note that has never been opened', () => {
    expect(noteFrecency(note('never', 999), new Map(), 1_000)).toBe(0);
  });

  it('returns the decayed score for a previously opened note', () => {
    const times = opens({ opened: stats(1_000, 6) });
    expect(
      noteFrecency(note('opened', 100), times, 1_000 + FRECENCY_HALF_LIFE_MS)
    ).toBeCloseTo(3, 6);
  });
});

describe('selectRecentNotes', () => {
  it('keeps frequently opened notes above a note opened only once right now', () => {
    const now = 10 * DAY_MS;
    const recent = selectRecentNotes(
      [note('frequent', 100), note('one-off', now), note('untouched', now)],
      opens({
        frequent: stats(now - 2 * DAY_MS, 5, 5),
        'one-off': stats(now, 1, 1)
      }),
      GROUPS,
      MAX_RECENT_NOTES,
      now
    );
    expect(ids(recent)).toEqual(['frequent', 'one-off', 'untouched']);
  });

  it('lets a newly frequent note overtake an old frequent note after decay', () => {
    const now = 60 * DAY_MS;
    const recent = selectRecentNotes(
      [note('stale', 100), note('rising', 100)],
      opens({
        stale: stats(now - 3 * FRECENCY_HALF_LIFE_MS, 6, 6), // 6 * 0.125 = 0.75
        rising: stats(now - DAY_MS, 3, 3) // ~2.85
      }),
      GROUPS,
      MAX_RECENT_NOTES,
      now
    );
    expect(ids(recent)).toEqual(['rising', 'stale']);
  });

  it('breaks equal scores by last open time, then last update, then id', () => {
    const now = 500;
    const recent = selectRecentNotes(
      [note('z', 100), note('y', 200), note('x', 200), note('w', 50)],
      opens({ z: stats(500, 2), w: stats(500, 2) }),
      GROUPS,
      MAX_RECENT_NOTES,
      now
    );
    expect(ids(recent)).toEqual(['z', 'w', 'x', 'y']);
  });

  it(`shows at most ${MAX_RECENT_NOTES} notes`, () => {
    const notes = Array.from({ length: 15 }, (_, index) =>
      note(`note-${index}`, index)
    );
    const recent = selectRecentNotes(
      notes,
      new Map(),
      GROUPS,
      MAX_RECENT_NOTES,
      1_000
    );
    expect(recent).toHaveLength(MAX_RECENT_NOTES);
    expect(recent[0].note.id).toBe('note-14');
    expect(recent[9].note.id).toBe('note-5');
  });

  it('skips open stats of notes missing from the list', () => {
    const recent = selectRecentNotes(
      [note('kept', 10)],
      opens({ deleted: stats(9_999, 20), kept: stats(20, 1) }),
      GROUPS,
      MAX_RECENT_NOTES,
      10_000
    );
    expect(ids(recent)).toEqual(['kept']);
  });

  it('lists sub-notes but not database rows', () => {
    const recent = selectRecentNotes(
      [
        note('parent', 1),
        note('child', 2, { parentId: 'parent' }),
        note('meeting', 3),
        note('row', 4, { parentId: 'parent', databaseId: 'db' })
      ],
      new Map(),
      GROUPS,
      MAX_RECENT_NOTES,
      1_000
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
      opens({ pinned: stats(99, 10) }),
      GROUPS,
      2,
      100
    );
    expect(ids(recent)).toEqual(['newer', 'older']);
  });

  it('is empty when there are no notes', () => {
    expect(
      selectRecentNotes([], opens({ gone: stats(5, 3) }), GROUPS, 10, 100)
    ).toEqual([]);
  });

  it('gives each note its location hint', () => {
    const recent = selectRecentNotes(
      [
        note('parent', 1, { title: 'Projects', groupId: 'work' }),
        note('child', 2, { title: 'Ideas', parentId: 'parent' })
      ],
      new Map(),
      GROUPS,
      MAX_RECENT_NOTES,
      100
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
  it('initializes new notes with score 1 and openCount 1', () => {
    const next = recordNoteOpens(new Map(), ['a', 'b'], 1_000);
    expect(next.get('a')).toEqual({
      lastOpenedAt: 1_000,
      score: 1,
      openCount: 1
    });
    expect(next.get('b')).toEqual({
      lastOpenedAt: 1_000,
      score: 1,
      openCount: 1
    });
  });

  it('ignores repeated opens of the same note within the visit cooldown', () => {
    const initial = recordNoteOpens(new Map(), ['a'], 1_000);
    const bounced = recordNoteOpens(
      initial,
      ['a'],
      1_000 + VISIT_COOLDOWN_MS - 1
    );
    expect(bounced).toBe(initial);
    expect(bounced.get('a')).toEqual({
      lastOpenedAt: 1_000,
      score: 1,
      openCount: 1
    });
  });

  it('accumulates decayed score and openCount once cooldown has elapsed', () => {
    const t0 = 1_000;
    const t1 = t0 + FRECENCY_HALF_LIFE_MS;
    const first = recordNoteOpens(new Map(), ['a'], t0);
    const second = recordNoteOpens(first, ['a'], t1);
    const entry = second.get('a');
    expect(entry).toBeDefined();
    expect(entry?.lastOpenedAt).toBe(t1);
    expect(entry?.openCount).toBe(2);
    expect(entry?.score).toBeCloseTo(1.5, 6);
  });

  it('returns the same map when nothing was opened', () => {
    const times = opens({ a: stats(1, 1) });
    expect(recordNoteOpens(times, [], 50)).toBe(times);
  });

  it(`caps stored entries to ${MAX_STORED_OPEN_TIMES} while preserving frequent notes`, () => {
    const now = 10 * DAY_MS;
    const full = new Map<string, NoteOpenStats>([
      ['frequent-anchor', stats(now - 2 * DAY_MS, 10, 10)]
    ]);
    for (let index = 1; index < MAX_STORED_OPEN_TIMES; index++) {
      full.set(`note-${index}`, stats(now - DAY_MS + index, 1, 1));
    }
    const next = recordNoteOpens(full, ['fresh'], now);
    expect(next.size).toBe(MAX_STORED_OPEN_TIMES);
    expect(next.has('frequent-anchor')).toBe(true);
    expect(next.has('fresh')).toBe(true);
    expect(next.has('note-1')).toBe(false);
  });
});

describe('capNoteOpenTimes', () => {
  it('keeps highest-frecency entries beyond the limit', () => {
    const now = 10 * DAY_MS;
    const capped = capNoteOpenTimes(
      opens({
        frequent: stats(now - DAY_MS, 5, 5),
        recentOnce: stats(now, 1, 1),
        oldOnce: stats(now - 5 * DAY_MS, 1, 1)
      }),
      2,
      now
    );
    expect([...capped.keys()].sort()).toEqual(['frequent', 'recentOnce']);
  });

  it('returns the same map within the limit', () => {
    const times = opens({ a: stats(1, 1) });
    expect(capNoteOpenTimes(times, 2)).toBe(times);
  });
});

describe('keepOpenTimesOfNotes', () => {
  it('drops ids of notes that no longer exist or cannot be listed', () => {
    const kept = keepOpenTimesOfNotes(
      opens({
        alive: stats(1, 2),
        deleted: stats(2, 5),
        row: stats(3, 4)
      }),
      [note('alive', 0), note('row', 0, { databaseId: 'db' })]
    );
    expect(Object.fromEntries(kept)).toEqual({ alive: stats(1, 2) });
  });

  it('returns the same map when every id still exists', () => {
    const times = opens({ alive: stats(1, 2) });
    expect(keepOpenTimesOfNotes(times, [note('alive', 0)])).toBe(times);
  });
});
