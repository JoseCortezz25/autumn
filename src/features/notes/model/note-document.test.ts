import { describe, expect, it } from 'vitest';
import {
  INITIAL_NOTE_DOCUMENT,
  hasUncommittedTitle,
  hasUnsavedChanges,
  isDirty,
  normalizeTitle,
  reduceNoteDocument,
  saveRequestOf
} from './note-document';
import type { NoteDocumentAction, NoteDocumentState } from './note-document';
import type { NoteDto } from '../api/note.contracts';

const UNTITLED = 'Untitled';

function note(overrides: Partial<NoteDto> = {}): NoteDto {
  return {
    id: 'n1',
    title: 'Title',
    content: 'Body',
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    parentId: null,
    databaseId: null,
    pinnedAt: null,
    icon: null,
    iconColor: null,
    ...overrides
  };
}

function run(...actions: NoteDocumentAction[]): NoteDocumentState {
  return actions.reduce(
    (state, action) => reduceNoteDocument(state, action, UNTITLED),
    INITIAL_NOTE_DOCUMENT
  );
}

function ready(state: NoteDocumentState) {
  if (state.kind !== 'ready') {
    throw new Error(`expected ready, got ${state.kind}`);
  }
  return state;
}

describe('normalizeTitle', () => {
  it('trims and falls back to untitled', () => {
    expect(normalizeTitle('  A  ', UNTITLED)).toBe('A');
    expect(normalizeTitle('   ', UNTITLED)).toBe(UNTITLED);
  });
});

describe('reduceNoteDocument', () => {
  it('loads into a clean ready state', () => {
    const state = ready(run({ type: 'loaded', note: note() }));
    expect(state.saveStatus).toBe('idle');
    expect(isDirty(state)).toBe(false);
    expect(hasUnsavedChanges(state, UNTITLED)).toBe(false);
  });

  it('marks edits pending and whitespace-only title changes as clean', () => {
    const edited = run(
      { type: 'loaded', note: note() },
      { type: 'edited', content: 'Body!' }
    );
    expect(ready(edited).saveStatus).toBe('pending');
    const trailing = run(
      { type: 'loaded', note: note() },
      { type: 'edited', title: 'Title  ' },
      { type: 'titleCommitted' }
    );
    expect(isDirty(trailing)).toBe(false);
    expect(hasUnsavedChanges(trailing, UNTITLED)).toBe(false);
  });

  it('stays pending when edits arrive during a save', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'v2' },
        { type: 'saveStarted' },
        { type: 'edited', content: 'v3' },
        { type: 'saveSucceeded', note: note({ content: 'v2', version: 2 }) }
      )
    );
    expect(state.saved.version).toBe(2);
    expect(state.draftContent).toBe('v3');
    expect(state.saveStatus).toBe('pending');
  });

  it('becomes saved when the draft matches the stored note', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'v2' },
        { type: 'saveStarted' },
        { type: 'saveSucceeded', note: note({ content: 'v2', version: 2 }) }
      )
    );
    expect(state.saveStatus).toBe('saved');
  });

  it('replaces the draft and raises a notice on conflict', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'mine' },
        {
          type: 'conflictResolved',
          note: note({ content: 'theirs', version: 5 })
        }
      )
    );
    expect(state.draftContent).toBe('theirs');
    expect(state.hasConflictNotice).toBe(true);
    expect(
      ready(reduceNoteDocument(state, { type: 'noticeDismissed' }, UNTITLED))
        .hasConflictNotice
    ).toBe(false);
  });

  it('applies external updates only when there are no unsent edits', () => {
    const external = note({ content: 'external', version: 3 });
    const clean = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'externalUpdate', note: external }
      )
    );
    expect(clean.draftContent).toBe('external');

    const dirty = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'mine' },
        { type: 'externalUpdate', note: external }
      )
    );
    expect(dirty.draftContent).toBe('mine');
    expect(dirty.saved.version).toBe(1);
  });

  it('records save errors and recovers on the next edit', () => {
    const failed = run(
      { type: 'loaded', note: note() },
      { type: 'edited', content: 'x' },
      { type: 'saveStarted' },
      { type: 'saveFailed', errorCode: 'storage_error' }
    );
    expect(ready(failed).saveStatus).toBe('error');
    const retried = reduceNoteDocument(
      failed,
      { type: 'edited', content: 'xy' },
      UNTITLED
    );
    expect(ready(retried).saveStatus).toBe('pending');
  });

  it('ignores edits before the note is loaded', () => {
    expect(run({ type: 'edited', content: 'x' }).kind).toBe('loading');
    expect(run({ type: 'missing' }).kind).toBe('missing');
  });
});

describe('title commit', () => {
  function typeTitle(...titles: string[]): NoteDocumentAction[] {
    return titles.map(title => ({ type: 'edited', title }));
  }

  it('keeps typed titles out of saves until committed', () => {
    const state = ready(
      run({ type: 'loaded', note: note() }, ...typeTitle('N', 'Ne', 'New'))
    );
    expect(state.draftTitle).toBe('New');
    expect(state.committedTitle).toBe('Title');
    expect(hasUncommittedTitle(state, UNTITLED)).toBe(true);
    // Nothing to send: the autosave must not run for a title-only edit.
    expect(isDirty(state)).toBe(false);
    // Still shown as unsaved, and still protected from external reloads.
    expect(state.saveStatus).toBe('pending');
    expect(hasUnsavedChanges(state, UNTITLED)).toBe(true);
  });

  it('content autosaves carry the last committed title, not the draft', () => {
    const state = ready(
      run({ type: 'loaded', note: note() }, ...typeTitle('Old'), {
        type: 'edited',
        content: 'Body 2'
      })
    );
    expect(isDirty(state)).toBe(true);
    expect(saveRequestOf(state)).toEqual({
      title: 'Title',
      content: 'Body 2',
      expectedVersion: 1
    });
  });

  it('a commit sends only the final, normalized title', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        ...typeTitle('O', 'Ol', 'Old', 'Old note  '),
        { type: 'titleCommitted' }
      )
    );
    expect(hasUncommittedTitle(state, UNTITLED)).toBe(false);
    expect(isDirty(state)).toBe(true);
    expect(saveRequestOf(state).title).toBe('Old note');
  });

  it('commits an emptied title as untitled', () => {
    const state = ready(
      run({ type: 'loaded', note: note() }, ...typeTitle(''), {
        type: 'titleCommitted'
      })
    );
    expect(saveRequestOf(state).title).toBe(UNTITLED);
  });

  it('is a no-op when the title did not change', () => {
    const loaded = run({ type: 'loaded', note: note() });
    expect(
      reduceNoteDocument(loaded, { type: 'titleCommitted' }, UNTITLED)
    ).toBe(loaded);
  });

  it('becomes saved once the committed title is stored', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        ...typeTitle('Renamed'),
        { type: 'titleCommitted' },
        { type: 'saveStarted' },
        {
          type: 'saveSucceeded',
          note: note({ title: 'Renamed', version: 2 })
        }
      )
    );
    expect(state.saveStatus).toBe('saved');
    expect(hasUnsavedChanges(state, UNTITLED)).toBe(false);
  });

  it('keeps typing during a save pending, without committing it', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'v2' },
        { type: 'saveStarted' },
        ...typeTitle('Typing'),
        { type: 'saveSucceeded', note: note({ content: 'v2', version: 2 }) }
      )
    );
    expect(state.saveStatus).toBe('pending');
    expect(isDirty(state)).toBe(false);
    expect(state.committedTitle).toBe('Title');
  });

  it('a commit while saving stays saving and saves next', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'v2' },
        { type: 'saveStarted' },
        ...typeTitle('Final'),
        { type: 'titleCommitted' }
      )
    );
    expect(state.saveStatus).toBe('saving');
    const after = ready(
      reduceNoteDocument(
        state,
        { type: 'saveSucceeded', note: note({ content: 'v2', version: 2 }) },
        UNTITLED
      )
    );
    expect(after.saveStatus).toBe('pending');
    expect(saveRequestOf(after)).toEqual({
      title: 'Final',
      content: 'v2',
      expectedVersion: 2
    });
  });

  it('never applies an external update over an uncommitted title', () => {
    const state = ready(
      run({ type: 'loaded', note: note() }, ...typeTitle('Mine'), {
        type: 'externalUpdate',
        note: note({ content: 'x', version: 4 })
      })
    );
    expect(state.draftTitle).toBe('Mine');
    expect(state.saved.version).toBe(1);
  });

  it('applies metadataUpdated icon changes without clobbering unsaved drafts', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'unsaved draft' },
        {
          type: 'metadataUpdated',
          note: note({ icon: 'rocket-launch', iconColor: 'purple' })
        }
      )
    );
    expect(state.saved.icon).toBe('rocket-launch');
    expect(state.saved.iconColor).toBe('purple');
    expect(state.draftContent).toBe('unsaved draft');
    expect(state.saveStatus).toBe('pending');
  });

  it('applies external icon metadata changes even when version is unchanged', () => {
    const state = ready(
      run(
        { type: 'loaded', note: note() },
        { type: 'edited', content: 'typing' },
        {
          type: 'externalUpdate',
          note: note({ icon: 'compass', iconColor: 'teal', version: 1 })
        }
      )
    );
    expect(state.saved.icon).toBe('compass');
    expect(state.saved.iconColor).toBe('teal');
    expect(state.draftContent).toBe('typing');
  });
});
