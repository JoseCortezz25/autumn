/**
 * The sidebar's "Pinned" section. Pins live in SQLite (`notes.pinned_at`), so
 * they follow the note list: a deleted note's pin is gone with it.
 */
import type { NoteSummaryDto } from '../api/note.contracts';
import { withLocationHints } from './note-location-hint';
import type { HintGroup, HintedNote } from './note-location-hint';

/**
 * Every pinned note in `notes`, oldest pin first (ties by id), so a new pin
 * goes last and the list stays stable. Any kind of note can be pinned,
 * database rows included. No cap.
 */
export function selectPinnedNotes(
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<HintGroup>
): HintedNote[] {
  const pinned = notes
    .flatMap(note =>
      note.pinnedAt === null ? [] : [{ note, pinnedAt: note.pinnedAt }]
    )
    .sort(
      (a, b) => a.pinnedAt - b.pinnedAt || a.note.id.localeCompare(b.note.id)
    )
    .map(({ note }) => note);
  return withLocationHints(pinned, notes, groups);
}
