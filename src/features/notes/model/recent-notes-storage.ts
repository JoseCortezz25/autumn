/**
 * Per-device persistence of note open frequency and recency stats (localStorage).
 * Storage can be missing, blocked or full; a read falls back to no stats and
 * a failed write leaves them in memory.
 */
import { capNoteOpenTimes, decayedOpenScore } from './recent-notes';
import type { NoteOpenStats, NoteOpenTimes } from './recent-notes';

export const NOTE_OPEN_TIMES_STORAGE_KEY = 'autumn.recent-notes';

const LEGACY_STORAGE_VERSION = 1;
const STORAGE_VERSION = 2;

interface LegacyStoredNoteOpen {
  noteId: string;
  openedAt: number;
}

interface StoredNoteOpen {
  noteId: string;
  lastOpenedAt: number;
  score: number;
  openCount: number;
}

interface StoredNoteOpenTimes {
  version: typeof STORAGE_VERSION;
  /** Highest frecency first. */
  opens: StoredNoteOpen[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isNonNegativeTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isLegacyStoredNoteOpen(value: unknown): value is LegacyStoredNoteOpen {
  return (
    isRecord(value) &&
    isNonEmptyString(value.noteId) &&
    isNonNegativeTimestamp(value.openedAt)
  );
}

function isStoredNoteOpen(value: unknown): value is StoredNoteOpen {
  return (
    isRecord(value) &&
    isNonEmptyString(value.noteId) &&
    isNonNegativeTimestamp(value.lastOpenedAt) &&
    typeof value.score === 'number' &&
    Number.isFinite(value.score) &&
    value.score > 0 &&
    typeof value.openCount === 'number' &&
    Number.isInteger(value.openCount) &&
    value.openCount >= 1
  );
}

export function serializeNoteOpenTimes(openTimes: NoteOpenTimes): string {
  const capped = capNoteOpenTimes(openTimes);
  let referenceNow = 0;
  for (const stats of capped.values()) {
    if (stats.lastOpenedAt > referenceNow) {
      referenceNow = stats.lastOpenedAt;
    }
  }
  const stored: StoredNoteOpenTimes = {
    version: STORAGE_VERSION,
    opens: [...capped]
      .sort(
        ([idA, a], [idB, b]) =>
          decayedOpenScore(b, referenceNow) -
            decayedOpenScore(a, referenceNow) ||
          b.lastOpenedAt - a.lastOpenedAt ||
          idA.localeCompare(idB)
      )
      .map(([noteId, stats]) => ({
        noteId,
        lastOpenedAt: stats.lastOpenedAt,
        score: stats.score,
        openCount: stats.openCount
      }))
  };
  return JSON.stringify(stored);
}

function parseLegacyEntries(entries: ReadonlyArray<unknown>): NoteOpenTimes {
  const openTimes = new Map<string, NoteOpenStats>();
  for (const entry of entries) {
    if (!isLegacyStoredNoteOpen(entry)) {
      continue;
    }
    const known = openTimes.get(entry.noteId);
    if (known === undefined || entry.openedAt > known.lastOpenedAt) {
      openTimes.set(entry.noteId, {
        lastOpenedAt: entry.openedAt,
        score: 1,
        openCount: 1
      });
    }
  }
  return capNoteOpenTimes(openTimes);
}

function parseV2Entries(entries: ReadonlyArray<unknown>): NoteOpenTimes {
  const openTimes = new Map<string, NoteOpenStats>();
  for (const entry of entries) {
    if (!isStoredNoteOpen(entry)) {
      continue;
    }
    const known = openTimes.get(entry.noteId);
    if (
      known === undefined ||
      entry.lastOpenedAt > known.lastOpenedAt ||
      (entry.lastOpenedAt === known.lastOpenedAt && entry.score > known.score)
    ) {
      openTimes.set(entry.noteId, {
        lastOpenedAt: entry.lastOpenedAt,
        score: entry.score,
        openCount: entry.openCount
      });
    }
  }
  return capNoteOpenTimes(openTimes);
}

/**
 * Rebuilds the open stats from stored JSON. Migrates v1 timestamp-only entries
 * to v2 frecency stats. Corrupt JSON or an unsupported version or shape yields
 * none; malformed entries are dropped; a repeated id keeps its newest entry;
 * at most `MAX_STORED_OPEN_TIMES` entries are kept.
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
  if (!isRecord(data) || !Array.isArray(data.opens)) {
    return new Map();
  }
  if (data.version === STORAGE_VERSION) {
    return parseV2Entries(data.opens);
  }
  if (data.version === LEGACY_STORAGE_VERSION) {
    return parseLegacyEntries(data.opens);
  }
  return new Map();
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
    // Storage can be unavailable (private mode, quota); stats stay in memory.
  }
}
