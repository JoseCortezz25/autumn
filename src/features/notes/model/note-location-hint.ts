/**
 * Where a note lives, as a short hint for sidebar rows outside the tree
 * (Pinned, Recent), so nested and same-named notes can be told apart.
 */
import type { NoteSummaryDto } from '../api/note.contracts';
import { noteMessages } from '../messages';
import type { SectionGroup } from './note-sections';
import { walkAncestors } from './note-tree';

export type HintGroup = Pick<SectionGroup, 'id' | 'name'>;

/** A sidebar row outside the tree and where the note lives. */
export interface HintedNote {
  note: NoteSummaryDto;
  /**
   * Its parent's title (a sub-note, or a database row's host), else its
   * group's name or "Ungrouped".
   */
  hint: string;
}

/**
 * Mirrors `buildNoteTree`: a sub-note is nested under its listed parent unless
 * its parent chain loops; otherwise the tree lists it at top level, in its
 * group (an unknown group falls back to "Ungrouped", like the sections do).
 * `pagesById` holds the notes the tree lists (no database rows), so a row's
 * hint is its host page.
 */
export function noteLocationHint(
  note: NoteSummaryDto,
  pagesById: ReadonlyMap<string, NoteSummaryDto>,
  groups: ReadonlyArray<HintGroup>
): string {
  const parent =
    note.parentId === null ? undefined : pagesById.get(note.parentId);
  if (parent !== undefined && !walkAncestors(note, pagesById).endsInLoop) {
    return parent.title.trim() === '' ? noteMessages.untitled : parent.title;
  }
  const group =
    note.groupId === null
      ? undefined
      : groups.find(candidate => candidate.id === note.groupId);
  return group?.name ?? noteMessages.sidebar.ungrouped;
}

/** `rows` with their hints, resolved against every listed note. */
export function withLocationHints(
  rows: ReadonlyArray<NoteSummaryDto>,
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<HintGroup>
): HintedNote[] {
  const pagesById = new Map(
    notes.filter(note => note.databaseId === null).map(note => [note.id, note])
  );
  return rows.map(note => ({
    note,
    hint: noteLocationHint(note, pagesById, groups)
  }));
}
