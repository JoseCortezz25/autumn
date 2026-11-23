import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import { noteMessages } from '../messages';
import { noteLocationHint, withLocationHints } from './note-location-hint';

function note(
  id: string,
  updatedAt: number,
  options: {
    title?: string;
    groupId?: string | null;
    parentId?: string | null;
    databaseId?: string | null;
    kind?: NoteSummaryDto['kind'];
  } = {}
): NoteSummaryDto {
  return {
    kind: options.kind ?? 'page',
    id,
    title: options.title ?? id,
    groupId: options.groupId ?? null,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: options.parentId ?? null,
    databaseId: options.databaseId ?? null,
    position: 0,
    pinnedAt: null
  };
}

const GROUPS = [
  { id: 'work', name: 'Work', position: 0 },
  { id: 'home', name: 'Home', position: 1 }
];

describe('noteLocationHint', () => {
  function pagesById(notes: ReadonlyArray<NoteSummaryDto>) {
    return new Map(notes.map(entry => [entry.id, entry]));
  }

  it("shows a sub-note's parent title", () => {
    const parent = note('parent', 1, { title: 'Projects', groupId: 'work' });
    const child = note('child', 2, {
      title: 'Ideas',
      parentId: 'parent',
      groupId: 'work'
    });
    expect(noteLocationHint(child, pagesById([parent, child]), GROUPS)).toBe(
      'Projects'
    );
  });

  it("shows a top-level note's group name", () => {
    const top = note('top', 1, { groupId: 'home' });
    expect(noteLocationHint(top, pagesById([top]), GROUPS)).toBe('Home');
  });

  it('tells apart two same-named notes in different places', () => {
    const parent = note('parent', 1, { title: 'Projects' });
    const nested = note('nested', 2, { title: 'Ideas', parentId: 'parent' });
    const grouped = note('grouped', 3, { title: 'Ideas', groupId: 'work' });
    const byId = pagesById([parent, nested, grouped]);
    expect(noteLocationHint(nested, byId, GROUPS)).toBe('Projects');
    expect(noteLocationHint(grouped, byId, GROUPS)).toBe('Work');
  });

  it('uses the ungrouped label for a note without a known group', () => {
    const loose = note('loose', 1);
    const orphan = note('orphan', 2, { groupId: 'deleted-group' });
    const byId = pagesById([loose, orphan]);
    expect(noteLocationHint(loose, byId, GROUPS)).toBe(
      noteMessages.sidebar.ungrouped
    );
    expect(noteLocationHint(orphan, byId, GROUPS)).toBe(
      noteMessages.sidebar.ungrouped
    );
  });

  it('falls back to the group when the tree lists the sub-note at top level', () => {
    // Its parent is gone, so the tree shows it at top level in its group.
    const orphan = note('orphan', 1, { parentId: 'gone', groupId: 'work' });
    expect(noteLocationHint(orphan, pagesById([orphan]), GROUPS)).toBe('Work');
    // Caught in a parent loop: the tree lists it at top level too.
    const a = note('a', 1, { parentId: 'b', groupId: 'home' });
    const b = note('b', 1, { parentId: 'a', groupId: 'work' });
    expect(noteLocationHint(a, pagesById([a, b]), GROUPS)).toBe('Home');
  });

  it('names an untitled parent', () => {
    const parent = note('parent', 1, { title: '  ' });
    const child = note('child', 2, { parentId: 'parent' });
    expect(noteLocationHint(child, pagesById([parent, child]), GROUPS)).toBe(
      noteMessages.untitled
    );
  });
});

describe('withLocationHints', () => {
  it("gives a database row its host page's title", () => {
    const host = note('host', 1, { title: 'Projects', groupId: 'work' });
    const row = note('row', 2, {
      title: 'Task',
      parentId: 'host',
      databaseId: 'db'
    });
    expect(
      withLocationHints([row, host], [host, row], GROUPS).map(entry => [
        entry.note.id,
        entry.hint
      ])
    ).toEqual([
      ['row', 'Projects'],
      ['host', 'Work']
    ]);
  });
});
