/**
 * Per-device persistence of when each note was last opened (localStorage).
 * Storage can be missing, blocked or full; a read falls back to no times and
 * a failed write leaves them in memory.
 */
import { capNoteOpenTimes } from './recent-notes';
import type { NoteOpenTimes } from './recent-notes';

export const NOTE_OPEN_TIMES_STORAGE_KEY = 'notacion.recent-notes';

const STORAGE_VERSION = 1;

interface StoredNoteOpen {
  noteId: string;
  openedAt: number;
}

interface StoredNoteOpenTimes {
  version: typeof STORAGE_VERSION;
  /** Newest first. */
  opens: StoredNoteOpen[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredNoteOpen(value: unknown): value is StoredNoteOpen {
  return (
    isRecord(value) &&
    typeof value.noteId === 'string' &&
    value.noteId !== '' &&
    typeof value.openedAt === 'number' &&
    Number.isFinite(value.openedAt) &&
    value.openedAt >= 0
  );
}

export function serializeNoteOpenTimes(openTimes: NoteOpenTimes): string {
  const stored: StoredNoteOpenTimes = {
    version: STORAGE_VERSION,
    opens: [...capNoteOpenTimes(openTimes)]
      .sort(([idA, a], [idB, b]) => b - a || idA.localeCompare(idB))
      .map(([noteId, openedAt]) => ({ noteId, openedAt }))
  };
  return JSON.stringify(stored);
}

/**
 * Rebuilds the open times from stored JSON. Corrupt JSON or another version
 * or shape yields none; malformed entries are dropped; a repeated id keeps
 * its newest time; at most `MAX_STORED_OPEN_TIMES` entries are kept.
 */
export function parseNoteOpenTimes(raw: string | null): NoteOpenTimes {
  if (!raw) {
    return new Map();
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return new Map();
  }
  if (
    !isRecord(data) ||
    data.version !== STORAGE_VERSION ||
    !Array.isArray(data.opens)
  ) {
    return new Map();
  }
  const openTimes = new Map<string, number>();
  for (const entry of data.opens) {
    if (!isStoredNoteOpen(entry)) {
      continue;
    }
    const known = openTimes.get(entry.noteId);
    if (known === undefined || entry.openedAt > known) {
      openTimes.set(entry.noteId, entry.openedAt);
    }
  }
  return capNoteOpenTimes(openTimes);
}

export function readNoteOpenTimes(
  storage: Pick<Storage, 'getItem'> | null
): NoteOpenTimes {
  try {
    return parseNoteOpenTimes(
      storage?.getItem(NOTE_OPEN_TIMES_STORAGE_KEY) ?? null
    );
  } catch {
    return new Map();
  }
}

export function writeNoteOpenTimes(
  storage: Pick<Storage, 'setItem'> | null,
  openTimes: NoteOpenTimes
): void {
  try {
    storage?.setItem(
      NOTE_OPEN_TIMES_STORAGE_KEY,
      serializeNoteOpenTimes(openTimes)
    );
  } catch {
    // Storage can be unavailable (private mode, quota); times stay in memory.
  }
}
