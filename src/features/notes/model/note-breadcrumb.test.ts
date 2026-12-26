import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import { noteMessages } from '../messages';
import {
  BREADCRUMB_KINDS,
  buildNoteBreadcrumb,
  collapseNoteBreadcrumb
} from './note-breadcrumb';
import type { NoteBreadcrumbItem } from './note-breadcrumb';

function note(
  id: string,
  options: { parentId?: string | null; databaseId?: string | null } = {}
): NoteSummaryDto {
  return {
    id,
    title: `Title ${id}`,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    parentId: options.parentId ?? null,
    databaseId: options.databaseId ?? null,
    position: 0,
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
}

const NO_DATABASES = new Map<string, string>();

function labels(items: NoteBreadcrumbItem[]): string[] {
  return items.map(item => item.label);
}

describe('buildNoteBreadcrumb', () => {
  it('returns only the current note for a top-level page', () => {
    const notes = [note('a')];
    const trail = buildNoteBreadcrumb('a', notes, NO_DATABASES);
    expect(labels(trail)).toEqual(['Title a']);
    expect(trail[0].kind).toBe(BREADCRUMB_KINDS.note);
  });

  it('lists the parent before the current page', () => {
    const notes = [note('root'), note('child', { parentId: 'root' })];
    const trail = buildNoteBreadcrumb('child', notes, NO_DATABASES);
    expect(trail.map(item => item.noteId)).toEqual(['root', 'child']);
    expect(labels(trail)).toEqual(['Title root', 'Title child']);
  });

  it('walks two levels up, root first', () => {
    const notes = [
      note('root'),
      note('parent', { parentId: 'root' }),
      note('current', { parentId: 'parent' })
    ];
    const trail = buildNoteBreadcrumb('current', notes, NO_DATABASES);
    expect(trail.map(item => item.noteId)).toEqual([
      'root',
      'parent',
      'current'
    ]);
  });

  it('inserts the database between a row and its host', () => {
    const notes = [
      note('host'),
      note('row', { parentId: 'host', databaseId: 'db-1' })
    ];
    const trail = buildNoteBreadcrumb(
      'row',
      notes,
      new Map([['db-1', 'Tasks']])
    );
    expect(trail).toEqual([
      { noteId: 'host', label: 'Title host', kind: BREADCRUMB_KINDS.note },
      { noteId: 'host', label: 'Tasks', kind: BREADCRUMB_KINDS.database },
      { noteId: 'row', label: 'Title row', kind: BREADCRUMB_KINDS.note }
    ]);
  });

  it('uses the fallback label when the database name is unknown', () => {
    const notes = [
      note('host'),
      note('row', { parentId: 'host', databaseId: 'db-9' })
    ];
    const trail = buildNoteBreadcrumb('row', notes, NO_DATABASES);
    expect(trail[1].label).toBe(noteMessages.breadcrumb.databaseFallback);
    expect(trail[1].kind).toBe(BREADCRUMB_KINDS.database);
  });

  it('stops at a missing parent and omits the database when the host is absent', () => {
    const notes = [note('orphan', { parentId: 'gone' })];
    expect(labels(buildNoteBreadcrumb('orphan', notes, NO_DATABASES))).toEqual([
      'Title orphan'
    ]);

    const row = [note('row', { parentId: 'gone', databaseId: 'db-1' })];
    const trail = buildNoteBreadcrumb('row', row, new Map([['db-1', 'Tasks']]));
    expect(trail.map(item => item.noteId)).toEqual(['row']);
  });

  it('stops at a parent loop without repeating notes', () => {
    const notes = [
      note('a', { parentId: 'b' }),
      note('b', { parentId: 'c' }),
      note('c', { parentId: 'b' })
    ];
    const trail = buildNoteBreadcrumb('a', notes, NO_DATABASES);
    expect(trail.map(item => item.noteId)).toEqual(['c', 'b', 'a']);
  });

  it('stops at a self-referencing parent', () => {
    const notes = [note('a', { parentId: 'a' })];
    expect(buildNoteBreadcrumb('a', notes, NO_DATABASES)).toHaveLength(1);
  });

  it('returns an empty trail when the note is not in the list', () => {
    expect(buildNoteBreadcrumb('missing', [note('a')], NO_DATABASES)).toEqual(
      []
    );
  });

  it('shows the untitled fallback for an empty title', () => {
    const blank = { ...note('a'), title: '  ' };
    expect(labels(buildNoteBreadcrumb('a', [blank], NO_DATABASES))).toEqual([
      noteMessages.untitled
    ]);
  });
});

describe('collapseNoteBreadcrumb', () => {
  function trailOf(length: number): NoteBreadcrumbItem[] {
    return Array.from({ length }, (_, index) => ({
      noteId: `n${index}`,
      label: `L${index}`,
      kind: BREADCRUMB_KINDS.note
    }));
  }

  it('keeps every item when the trail is short', () => {
    const segments = collapseNoteBreadcrumb(trailOf(4));
    expect(segments.every(segment => segment.kind === 'crumb')).toBe(true);
    expect(segments).toHaveLength(4);
  });

  it('keeps the root and the last two items, collapsing the middle', () => {
    const segments = collapseNoteBreadcrumb(trailOf(6));
    expect(segments.map(segment => segment.kind)).toEqual([
      'crumb',
      'ellipsis',
      'crumb',
      'crumb'
    ]);
    const [root, ellipsis, penultimate, last] = segments;
    expect(root).toEqual({ kind: 'crumb', item: trailOf(6)[0] });
    expect(ellipsis).toEqual({
      kind: 'ellipsis',
      hidden: trailOf(6).slice(1, 4)
    });
    expect(penultimate).toEqual({ kind: 'crumb', item: trailOf(6)[4] });
    expect(last).toEqual({ kind: 'crumb', item: trailOf(6)[5] });
  });
});
