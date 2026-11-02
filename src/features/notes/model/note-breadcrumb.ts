import type { NoteSummaryDto } from '../api/note.contracts';
import { noteMessages } from '../messages';
import { walkAncestors } from './note-tree';

export const BREADCRUMB_KINDS = {
  note: 'note',
  database: 'database'
} as const;

export type BreadcrumbKind =
  (typeof BREADCRUMB_KINDS)[keyof typeof BREADCRUMB_KINDS];

/**
 * One step of the trail. A `note` crumb opens its note. A `database` crumb
 * names the database a row belongs to; its `noteId` is the host note, where
 * the database lives.
 */
export interface NoteBreadcrumbItem {
  noteId: string;
  label: string;
  kind: BreadcrumbKind;
}

/** Trails longer than this keep the root, one ellipsis and the last two. */
export const BREADCRUMB_MAX_ITEMS = 4;

export type NoteBreadcrumbSegment =
  | { kind: 'crumb'; item: NoteBreadcrumbItem }
  | { kind: 'ellipsis'; hidden: NoteBreadcrumbItem[] };

function labelOf(title: string): string {
  return title.trim() === '' ? noteMessages.untitled : title;
}

/**
 * The trail from the top-level page down to `noteId`, current note last.
 * Ordinary pages show their ancestors; a database row shows its host and then
 * its database, before the row itself. Returns an empty trail when the note is
 * not in `notes`. A missing parent or a parent loop stops the trail there.
 */
export function buildNoteBreadcrumb(
  noteId: string,
  notes: ReadonlyArray<NoteSummaryDto>,
  databaseNames: ReadonlyMap<string, string>
): NoteBreadcrumbItem[] {
  const notesById = new Map(notes.map(note => [note.id, note]));
  const current = notesById.get(noteId);
  if (current === undefined) {
    return [];
  }

  const { ancestors } = walkAncestors(current, notesById);
  const trail: NoteBreadcrumbItem[] = [...ancestors].reverse().map(note => ({
    noteId: note.id,
    label: labelOf(note.title),
    kind: BREADCRUMB_KINDS.note
  }));

  const host = ancestors[0];
  if (current.databaseId !== null && host?.id === current.parentId) {
    trail.push({
      noteId: host.id,
      label:
        databaseNames.get(current.databaseId) ??
        noteMessages.breadcrumb.databaseFallback,
      kind: BREADCRUMB_KINDS.database
    });
  }

  trail.push({
    noteId: current.id,
    label: labelOf(current.title),
    kind: BREADCRUMB_KINDS.note
  });
  return trail;
}

/**
 * Splits a trail into visible crumbs and ellipses. A trail longer than
 * `BREADCRUMB_MAX_ITEMS` keeps the root, one ellipsis holding the hidden
 * middle, and the last two items.
 */
export function collapseNoteBreadcrumb(
  items: ReadonlyArray<NoteBreadcrumbItem>,
  maxItems: number = BREADCRUMB_MAX_ITEMS
): NoteBreadcrumbSegment[] {
  if (items.length <= maxItems) {
    return items.map(item => ({ kind: 'crumb', item }));
  }
  const [root] = items;
  const tail = items.slice(-2);
  const hidden = items.slice(1, -2);
  return [
    { kind: 'crumb', item: root },
    { kind: 'ellipsis', hidden },
    ...tail.map(item => ({ kind: 'crumb' as const, item }))
  ];
}
