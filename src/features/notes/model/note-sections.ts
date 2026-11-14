import type { NoteSummaryDto } from '../api/note.contracts';

/** Minimal group shape the sidebar needs (structurally satisfied by `GroupDto`). */
export interface SectionGroup {
  id: string;
  name: string;
  position: number;
}

export const UNGROUPED_SECTION_KEY = 'ungrouped';

export type NoteSection =
  | {
      kind: 'group';
      key: string;
      group: SectionGroup;
      notes: NoteSummaryDto[];
    }
  | { kind: 'ungrouped'; key: 'ungrouped'; notes: NoteSummaryDto[] };

export function sortNotesByRecency(
  notes: ReadonlyArray<NoteSummaryDto>
): NoteSummaryDto[] {
  return [...notes].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)
  );
}

/**
 * Manual order of the top-level notes of a group (contract §3.1): `position`
 * first, recency only breaks ties.
 */
export function sortNotesByPosition(
  notes: ReadonlyArray<NoteSummaryDto>
): NoteSummaryDto[] {
  return [...notes].sort(
    (a, b) =>
      a.position - b.position ||
      b.updatedAt - a.updatedAt ||
      a.id.localeCompare(b.id)
  );
}

export function sortGroupsByPosition<TGroup extends SectionGroup>(
  groups: ReadonlyArray<TGroup>
): TGroup[] {
  return [...groups].sort(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name)
  );
}

/**
 * One section per group (ordered by `position`) followed by "Ungrouped".
 * Notes inside a section follow their manual order (`position`). Notes pointing to an unknown group
 * (e.g. deleted a moment ago) fall back to "Ungrouped".
 */
export function buildNoteSections(
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<SectionGroup>
): NoteSection[] {
  const byGroup = new Map<string, NoteSummaryDto[]>();
  const ungrouped: NoteSummaryDto[] = [];
  const knownGroupIds = new Set(groups.map(group => group.id));

  for (const note of sortNotesByPosition(notes)) {
    if (note.groupId && knownGroupIds.has(note.groupId)) {
      const bucket = byGroup.get(note.groupId) ?? [];
      bucket.push(note);
      byGroup.set(note.groupId, bucket);
    } else {
      ungrouped.push(note);
    }
  }

  const sections: NoteSection[] = sortGroupsByPosition(groups).map(group => ({
    kind: 'group',
    key: group.id,
    group,
    notes: byGroup.get(group.id) ?? []
  }));
  sections.push({
    kind: 'ungrouped',
    key: UNGROUPED_SECTION_KEY,
    notes: ungrouped
  });
  return sections;
}

/** Key of the sidebar section a note is listed in (see `buildNoteSections`). */
export function sectionKeyOfNote(
  note: Pick<NoteSummaryDto, 'groupId'>,
  groups: ReadonlyArray<SectionGroup>
): string {
  const { groupId } = note;
  return groupId && groups.some(group => group.id === groupId)
    ? groupId
    : UNGROUPED_SECTION_KEY;
}

/**
 * Group a "new note" lands in (Obsidian's "current folder" rule): the group of
 * the open note, or ungrouped when no note is open, the open note is
 * ungrouped, or its group no longer exists.
 */
export function resolveNewNoteGroupId(
  openNoteId: string | null,
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<SectionGroup>
): string | null {
  if (!openNoteId) {
    return null;
  }
  const openNote = notes.find(note => note.id === openNoteId);
  if (!openNote) {
    return null;
  }
  const key = sectionKeyOfNote(openNote, groups);
  return key === UNGROUPED_SECTION_KEY ? null : key;
}
