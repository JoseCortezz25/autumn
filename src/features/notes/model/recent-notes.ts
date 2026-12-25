/**
 * The sidebar's "Recent" (frecency) section (presentation state).
 *
 * Notes are ranked by frecency: visit frequency weighted by exponential time
 * decay, with a per-note cooldown so brief back-and-forth switches do not
 * bounce a note to the top after a single open. Open stats are navigation
 * history: they live in the webview, never in SQLite.
 */
import type { NoteSummaryDto } from '../api/note.contracts';
import { withLocationHints } from './note-location-hint';
import type { HintGroup, HintedNote } from './note-location-hint';

export interface NoteOpenStats {
  /** Decayed visit score evaluated at `lastOpenedAt`. */
  score: number;
  /** Last time a qualifying open was recorded (ms since the epoch). */
  lastOpenedAt: number;
  /** Total qualifying opens recorded for this note. */
  openCount: number;
}

/** Note id → per-device open frequency and recency stats. */
export type NoteOpenTimes = ReadonlyMap<string, NoteOpenStats>;

/** Rows the Recent section shows at most. */
export const MAX_RECENT_NOTES = 10;

/** Open stats remembered per device; the lowest-frecency are forgotten first. */
export const MAX_STORED_OPEN_TIMES = 100;

/** Time for an idle note's visit score to halve (14 days). */
export const FRECENCY_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

/** Minimum gap between two opens of the same note to count as a new visit (5 min). */
export const VISIT_COOLDOWN_MS = 5 * 60 * 1000;

/** Notes the tree lists (pages, nested or not); not database rows. */
function isListedInTree(note: NoteSummaryDto): boolean {
  return note.databaseId === null;
}

/** Visit score decayed from `stats.lastOpenedAt` to `now`. */
export function decayedOpenScore(stats: NoteOpenStats, now: number): number {
  const elapsed = Math.max(0, now - stats.lastOpenedAt);
  if (elapsed === 0) {
    return stats.score;
  }
  return stats.score * Math.pow(0.5, elapsed / FRECENCY_HALF_LIFE_MS);
}

/** Frecency score of a note at `now` (`0` when it has never been opened). */
export function noteFrecency(
  note: NoteSummaryDto,
  openTimes: NoteOpenTimes,
  now: number = Date.now()
): number {
  const stats = openTimes.get(note.id);
  return stats === undefined ? 0 : decayedOpenScore(stats, now);
}

function latestTimestamp(openTimes: NoteOpenTimes): number {
  let latest = 0;
  for (const stats of openTimes.values()) {
    if (stats.lastOpenedAt > latest) {
      latest = stats.lastOpenedAt;
    }
  }
  return latest;
}

/** The highest-frecency `max` entries (the same map when within the limit). */
export function capNoteOpenTimes(
  openTimes: NoteOpenTimes,
  max: number = MAX_STORED_OPEN_TIMES,
  now: number = latestTimestamp(openTimes)
): NoteOpenTimes {
  if (openTimes.size <= max) {
    return openTimes;
  }
  return new Map(
    [...openTimes]
      .sort(
        ([idA, a], [idB, b]) =>
          decayedOpenScore(b, now) - decayedOpenScore(a, now) ||
          b.lastOpenedAt - a.lastOpenedAt ||
          idA.localeCompare(idB)
      )
      .slice(0, max)
  );
}

/**
 * Notes that just became visible in a pane: the ones in `visibleIds` that
 * were not visible before. A note that stays on screen (its pane gets focus,
 * a split opens next to it) is not opened again.
 */
export function newlyVisibleNoteIds(
  previousIds: ReadonlySet<string>,
  visibleIds: ReadonlyArray<string>
): string[] {
  return visibleIds.filter(
    (noteId, index) =>
      !previousIds.has(noteId) && visibleIds.indexOf(noteId) === index
  );
}

/**
 * Records qualifying opens at `now` (capped). Re-opening the same note within
 * `VISIT_COOLDOWN_MS` is ignored so rapid switching does not inflate its rank.
 */
export function recordNoteOpens(
  openTimes: NoteOpenTimes,
  noteIds: ReadonlyArray<string>,
  now: number
): NoteOpenTimes {
  if (noteIds.length === 0) {
    return openTimes;
  }
  let next: Map<string, NoteOpenStats> | null = null;
  for (const noteId of noteIds) {
    const previous = (next ?? openTimes).get(noteId);
    if (
      previous !== undefined &&
      now >= previous.lastOpenedAt &&
      now - previous.lastOpenedAt < VISIT_COOLDOWN_MS
    ) {
      continue;
    }
    if (next === null) {
      next = new Map(openTimes);
    }
    const updated: NoteOpenStats =
      previous === undefined
        ? { score: 1, lastOpenedAt: now, openCount: 1 }
        : {
            score: decayedOpenScore(previous, now) + 1,
            lastOpenedAt: now,
            openCount: previous.openCount + 1
          };
    next.set(noteId, updated);
  }
  if (next === null) {
    return openTimes;
  }
  return capNoteOpenTimes(next, MAX_STORED_OPEN_TIMES, now);
}

/**
 * Forgets notes that no longer exist (or that the section never lists), given
 * the complete note list. The same map when nothing is dropped.
 */
export function keepOpenTimesOfNotes(
  openTimes: NoteOpenTimes,
  notes: ReadonlyArray<NoteSummaryDto>
): NoteOpenTimes {
  const listedIds = new Set(notes.filter(isListedInTree).map(note => note.id));
  const kept = [...openTimes].filter(([noteId]) => listedIds.has(noteId));
  return kept.length === openTimes.size ? openTimes : new Map(kept);
}

/**
 * The highest-frecency notes (ties: last open, last update, then id). Notes
 * with no recorded opens fall back to `updatedAt` after visited ones. Only
 * notes in `notes` are listed, and pinned notes are left out.
 */
export function selectRecentNotes(
  notes: ReadonlyArray<NoteSummaryDto>,
  openTimes: NoteOpenTimes,
  groups: ReadonlyArray<HintGroup>,
  limit: number = MAX_RECENT_NOTES,
  now: number = Date.now()
): HintedNote[] {
  const recent = notes
    .filter(note => isListedInTree(note) && note.pinnedAt === null)
    .map(note => {
      const stats = openTimes.get(note.id);
      return {
        note,
        frecency: stats === undefined ? 0 : decayedOpenScore(stats, now),
        lastOpenedAt: stats?.lastOpenedAt ?? Number.NEGATIVE_INFINITY
      };
    })
    .sort(
      (a, b) =>
        b.frecency - a.frecency ||
        b.lastOpenedAt - a.lastOpenedAt ||
        b.note.updatedAt - a.note.updatedAt ||
        a.note.id.localeCompare(b.note.id)
    )
    .slice(0, limit)
    .map(({ note }) => note);
  return withLocationHints(recent, notes, groups);
}
