import { describe, expect, it } from 'vitest';
import { MAX_STORED_OPEN_TIMES } from './recent-notes';
import type { NoteOpenStats } from './recent-notes';
import {
  NOTE_OPEN_TIMES_STORAGE_KEY,
  parseNoteOpenTimes,
  readNoteOpenTimes,
  serializeNoteOpenTimes,
  writeNoteOpenTimes
} from './recent-notes-storage';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

const throwingStorage = {
  getItem: (): string | null => {
    throw new Error('blocked');
  },
  setItem: (): void => {
    throw new Error('blocked');
  }
};

function stored(opens: unknown, version: unknown = 2): string {
  return JSON.stringify({ version, opens });
}

function stats(
  lastOpenedAt: number,
  score: number,
  openCount: number
): NoteOpenStats {
  return { lastOpenedAt, score, openCount };
}

describe('parseNoteOpenTimes', () => {
  it('round-trips v2 frecency stats through serialization', () => {
    const times = new Map<string, NoteOpenStats>([
      ['a', stats(10, 3.5, 4)],
      ['b', stats(20, 1, 1)]
    ]);
    const parsed = parseNoteOpenTimes(serializeNoteOpenTimes(times));
    expect(Object.fromEntries(parsed)).toEqual({
      a: stats(10, 3.5, 4),
      b: stats(20, 1, 1)
    });
  });

  it('migrates v1 open times to score 1 and openCount 1', () => {
    const parsed = parseNoteOpenTimes(
      stored(
        [
          { noteId: 'a', openedAt: 500 },
          { noteId: 'b', openedAt: 900 },
          { noteId: 'a', openedAt: 800 }
        ],
        1
      )
    );
    expect(Object.fromEntries(parsed)).toEqual({
      a: stats(800, 1, 1),
      b: stats(900, 1, 1)
    });
  });

  it('is empty for nothing stored or invalid JSON', () => {
    expect(parseNoteOpenTimes(null).size).toBe(0);
    expect(parseNoteOpenTimes('').size).toBe(0);
    expect(parseNoteOpenTimes('{not json').size).toBe(0);
  });

  it('ignores unsupported versions and shapes', () => {
    expect(
      parseNoteOpenTimes(
        stored([{ noteId: 'a', lastOpenedAt: 1, score: 1, openCount: 1 }], 0)
      ).size
    ).toBe(0);
    expect(
      parseNoteOpenTimes(
        stored([{ noteId: 'a', lastOpenedAt: 1, score: 1, openCount: 1 }], 3)
      ).size
    ).toBe(0);
    expect(parseNoteOpenTimes(JSON.stringify({ a: 1 })).size).toBe(0);
    expect(parseNoteOpenTimes(JSON.stringify([['a', 1]])).size).toBe(0);
    expect(parseNoteOpenTimes(stored({ a: 1 })).size).toBe(0);
  });

  it('drops malformed v2 entries and keeps the valid ones', () => {
    const parsed = parseNoteOpenTimes(
      stored([
        { noteId: 'good', lastOpenedAt: 5, score: 2.5, openCount: 3 },
        { noteId: '', lastOpenedAt: 5, score: 1, openCount: 1 },
        { noteId: 'no-time', score: 1, openCount: 1 },
        { noteId: 'zero-score', lastOpenedAt: 5, score: 0, openCount: 1 },
        { noteId: 'bad-count', lastOpenedAt: 5, score: 1, openCount: 0 },
        { noteId: 'float-count', lastOpenedAt: 5, score: 1, openCount: 1.5 },
        { noteId: 'negative', lastOpenedAt: -1, score: 1, openCount: 1 },
        'garbage',
        null
      ])
    );
    expect(Object.fromEntries(parsed)).toEqual({
      good: stats(5, 2.5, 3)
    });
  });

  it('keeps the newest entry of a duplicated v2 id', () => {
    const parsed = parseNoteOpenTimes(
      stored([
        { noteId: 'a', lastOpenedAt: 5, score: 1, openCount: 1 },
        { noteId: 'a', lastOpenedAt: 9, score: 4, openCount: 4 },
        { noteId: 'a', lastOpenedAt: 7, score: 2, openCount: 2 }
      ])
    );
    expect(parsed.get('a')).toEqual(stats(9, 4, 4));
  });

  it(`keeps at most ${MAX_STORED_OPEN_TIMES} entries`, () => {
    const entries = Array.from(
      { length: MAX_STORED_OPEN_TIMES + 10 },
      (_, index) => ({
        noteId: `note-${index}`,
        lastOpenedAt: index + 1,
        score: 1,
        openCount: 1
      })
    );
    const parsed = parseNoteOpenTimes(stored(entries));
    expect(parsed.size).toBe(MAX_STORED_OPEN_TIMES);
    expect(parsed.has('note-0')).toBe(false);
    expect(parsed.has(`note-${MAX_STORED_OPEN_TIMES + 9}`)).toBe(true);
  });
});

describe('note open times storage', () => {
  it('writes and reads back under its key', () => {
    const storage = memoryStorage();
    writeNoteOpenTimes(storage, new Map([['a', stats(42, 3, 3)]]));
    expect(storage.values.has(NOTE_OPEN_TIMES_STORAGE_KEY)).toBe(true);
    expect(readNoteOpenTimes(storage).get('a')).toEqual(stats(42, 3, 3));
  });

  it('reads nothing when storage is missing, empty, throws or is corrupt', () => {
    expect(readNoteOpenTimes(null).size).toBe(0);
    expect(readNoteOpenTimes(memoryStorage()).size).toBe(0);
    expect(readNoteOpenTimes(throwingStorage).size).toBe(0);
    const corrupt = memoryStorage();
    corrupt.values.set(NOTE_OPEN_TIMES_STORAGE_KEY, '{"version":2,');
    expect(readNoteOpenTimes(corrupt).size).toBe(0);
  });

  it('never throws when storage is missing or throws on write', () => {
    expect(() =>
      writeNoteOpenTimes(null, new Map([['a', stats(1, 1, 1)]]))
    ).not.toThrow();
    expect(() =>
      writeNoteOpenTimes(throwingStorage, new Map([['a', stats(1, 1, 1)]]))
    ).not.toThrow();
  });
});
