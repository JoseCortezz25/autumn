/**
 * The sidebar's "Recent" section (presentation state).
 *
 * A note's recency is the newer of when it was last opened in this app (shown
 * in a pane or tab, remembered per device) and its `updatedAt`. Open times are
 * navigation history: they live in the webview, never in SQLite.
 */
import type { NoteSummaryDto } from '../api/note.contracts';
import { withLocationHints } from './note-location-hint';
import type { HintGroup, HintedNote } from './note-location-hint';

/** Note id → when it was last shown in a pane or tab (ms since the epoch). */
export type NoteOpenTimes = ReadonlyMap<string, number>;

/** Rows the Recent section shows at most. */
export const MAX_RECENT_NOTES = 10;

/** Open times remembered per device; the oldest are forgotten first. */
export const MAX_STORED_OPEN_TIMES = 50;

/** Notes the tree lists (pages and meetings, nested or not); not database rows. */
function isListedInTree(note: NoteSummaryDto): boolean {
  return note.databaseId === null;
}

/** The newer of the last open and the last update. */
export function noteRecency(
  note: NoteSummaryDto,
  openTimes: NoteOpenTimes
): number {
  return Math.max(
    note.updatedAt,
    openTimes.get(note.id) ?? Number.NEGATIVE_INFINITY
  );
}

/** The newest `max` open times (the same map when within the limit). */
export function capNoteOpenTimes(
  openTimes: NoteOpenTimes,
  max: number = MAX_STORED_OPEN_TIMES
): NoteOpenTimes {
  if (openTimes.size <= max) {
    return openTimes;
  }
  return new Map(
    [...openTimes]
      .sort(([idA, a], [idB, b]) => b - a || idA.localeCompare(idB))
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

/** Stamps the notes that were just shown with `now` (capped). */
export function recordNoteOpens(
  openTimes: NoteOpenTimes,
  noteIds: ReadonlyArray<string>,
  now: number
): NoteOpenTimes {
  if (noteIds.length === 0) {
    return openTimes;
  }
  const next = new Map(openTimes);
  for (const noteId of noteIds) {
    next.set(noteId, now);
  }
  return capNoteOpenTimes(next);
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
 * The most recent notes, newest first (ties: last update, then id). Only notes
 * in `notes` are listed, so open times of deleted notes never show. Pinned
 * notes are left out: the Pinned section already shows them.
 */
export function selectRecentNotes(
  notes: ReadonlyArray<NoteSummaryDto>,
  openTimes: NoteOpenTimes,
  groups: ReadonlyArray<HintGroup>,
  limit: number = MAX_RECENT_NOTES
): HintedNote[] {
  const recent = notes
    .filter(note => isListedInTree(note) && note.pinnedAt === null)
    .map(note => ({ note, recency: noteRecency(note, openTimes) }))
    .sort(
      (a, b) =>
        b.recency - a.recency ||
        b.note.updatedAt - a.note.updatedAt ||
        a.note.id.localeCompare(b.note.id)
    )
    .slice(0, limit)
    .map(({ note }) => note);
  return withLocationHints(recent, notes, groups);
}
