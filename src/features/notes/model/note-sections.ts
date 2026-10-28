import type { NoteSummaryDto } from '../api/note.contracts';

/** Minimal group shape the sidebar needs (structurally satisfied by `GroupDto`). */
export interface SectionGroup {
  id: string;
  name: string;
  position: number;
}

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

export function sortGroupsByPosition<TGroup extends SectionGroup>(
  groups: ReadonlyArray<TGroup>
): TGroup[] {
  return [...groups].sort(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name)
  );
}

/**
 * One section per group (ordered by `position`) followed by "Ungrouped".
 * Notes inside a section are newest first. Notes pointing to an unknown group
 * (e.g. deleted a moment ago) fall back to "Ungrouped".
 */
export function buildNoteSections(
  notes: ReadonlyArray<NoteSummaryDto>,
  groups: ReadonlyArray<SectionGroup>
): NoteSection[] {
  const byGroup = new Map<string, NoteSummaryDto[]>();
  const ungrouped: NoteSummaryDto[] = [];
  const knownGroupIds = new Set(groups.map(group => group.id));

  for (const note of sortNotesByRecency(notes)) {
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
  sections.push({ kind: 'ungrouped', key: 'ungrouped', notes: ungrouped });
  return sections;
}
