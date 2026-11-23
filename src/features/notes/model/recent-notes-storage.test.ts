import { describe, expect, it } from 'vitest';
import { MAX_STORED_OPEN_TIMES } from './recent-notes';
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

function stored(opens: unknown, version: unknown = 1): string {
  return JSON.stringify({ version, opens });
}

describe('parseNoteOpenTimes', () => {
  it('round-trips through serialization', () => {
    const times = new Map([
      ['a', 10],
      ['b', 20]
    ]);
    const parsed = parseNoteOpenTimes(serializeNoteOpenTimes(times));
    expect(Object.fromEntries(parsed)).toEqual({ a: 10, b: 20 });
  });

  it('is empty for nothing stored or invalid JSON', () => {
    expect(parseNoteOpenTimes(null).size).toBe(0);
    expect(parseNoteOpenTimes('').size).toBe(0);
    expect(parseNoteOpenTimes('{not json').size).toBe(0);
  });

  it('ignores other versions and shapes', () => {
    expect(
      parseNoteOpenTimes(stored([{ noteId: 'a', openedAt: 1 }], 0)).size
    ).toBe(0);
    expect(
      parseNoteOpenTimes(stored([{ noteId: 'a', openedAt: 1 }], 2)).size
    ).toBe(0);
    expect(parseNoteOpenTimes(JSON.stringify({ a: 1 })).size).toBe(0);
    expect(parseNoteOpenTimes(JSON.stringify([['a', 1]])).size).toBe(0);
    expect(parseNoteOpenTimes(stored({ a: 1 })).size).toBe(0);
  });

  it('drops malformed entries and keeps the valid ones', () => {
    const parsed = parseNoteOpenTimes(
      stored([
        { noteId: 'good', openedAt: 5 },
        { noteId: '', openedAt: 5 },
        { noteId: 'no-time' },
        { noteId: 'text-time', openedAt: '5' },
        { noteId: 'negative', openedAt: -1 },
        { noteId: 'not-finite', openedAt: null },
        'garbage',
        null
      ])
    );
    expect(Object.fromEntries(parsed)).toEqual({ good: 5 });
  });

  it('keeps the newest time of a duplicated id', () => {
    const parsed = parseNoteOpenTimes(
      stored([
        { noteId: 'a', openedAt: 5 },
        { noteId: 'a', openedAt: 9 },
        { noteId: 'a', openedAt: 7 }
      ])
    );
    expect(parsed.get('a')).toBe(9);
  });

  it(`keeps at most ${MAX_STORED_OPEN_TIMES} entries, newest first`, () => {
    const entries = Array.from(
      { length: MAX_STORED_OPEN_TIMES + 10 },
      (_, index) => ({
        noteId: `note-${index}`,
        openedAt: index + 1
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
    writeNoteOpenTimes(storage, new Map([['a', 42]]));
    expect(storage.values.has(NOTE_OPEN_TIMES_STORAGE_KEY)).toBe(true);
    expect(readNoteOpenTimes(storage).get('a')).toBe(42);
  });

  it('reads nothing when storage is missing, empty, throws or is corrupt', () => {
    expect(readNoteOpenTimes(null).size).toBe(0);
    expect(readNoteOpenTimes(memoryStorage()).size).toBe(0);
    expect(readNoteOpenTimes(throwingStorage).size).toBe(0);
    const corrupt = memoryStorage();
    corrupt.values.set(NOTE_OPEN_TIMES_STORAGE_KEY, '{"version":1,');
    expect(readNoteOpenTimes(corrupt).size).toBe(0);
  });

  it('never throws when storage is missing or throws on write', () => {
    expect(() => writeNoteOpenTimes(null, new Map([['a', 1]]))).not.toThrow();
    expect(() =>
      writeNoteOpenTimes(throwingStorage, new Map([['a', 1]]))
    ).not.toThrow();
  });
});
