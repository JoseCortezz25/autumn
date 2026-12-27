import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '@/features/notes/api/note.contracts';
import {
  createTabLayout,
  reduceTabLayout
} from '@/features/tabs/model/tab-layout';
import type {
  TabLayout,
  TabLayoutAction
} from '@/features/tabs/model/tab-layout';
import { existingNoteIds } from './existing-note-ids';

function note(id: string): NoteSummaryDto {
  return {
    id,
    title: id,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    parentId: null,
    databaseId: null,
    position: 0,
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
}

function reduceAll(actions: ReadonlyArray<TabLayoutAction>): TabLayout {
  return actions.reduce(reduceTabLayout, createTabLayout());
}

function openNoteIds(layout: TabLayout): string[] {
  return layout.tabs.map(tab => tab.noteId);
}

describe('existingNoteIds', () => {
  it('lists every note id once the full list is loaded', () => {
    const fullList = {
      notes: [note('a'), note('b')],
      isFullList: true
    };

    expect(existingNoteIds(fullList)).toEqual(['a', 'b']);
  });

  it('knows nothing while the list holds search results', () => {
    // Also right after the query is cleared, until the full list lands.
    const searching = { notes: [note('b')], isFullList: false };

    expect(existingNoteIds(searching)).toBeNull();
  });

  it('keeps a split opened from search when the search is cleared', () => {
    // A split of `a` and `b`, where `b` was opened from the search results.
    const layout = reduceAll([
      { type: 'openNoteInNewTab', noteId: 'a' },
      { type: 'openNoteInNewTab', noteId: 'b' },
      { type: 'toggleSplit' }
    ]);
    expect(layout.split).not.toBeNull();

    // The query was just cleared: `isSearching` already flipped, but the
    // full list has not landed yet, so `notes` still holds the old results.
    const clearedBeforeReload = { notes: [note('b')], isFullList: false };
    const noteIds = existingNoteIds(clearedBeforeReload);
    const next =
      noteIds === null
        ? layout
        : reduceTabLayout(layout, { type: 'keepNotes', noteIds });

    expect(openNoteIds(next).sort()).toEqual(['a', 'b']);
    expect(next).toBe(layout);
  });
});
