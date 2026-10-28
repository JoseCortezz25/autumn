import { describe, expect, it } from 'vitest';
import {
  INITIAL_NOTE_DOCUMENT,
  isDirty,
  normalizeTitle,
  reduceNoteDocument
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
    expect(isDirty(state, UNTITLED)).toBe(false);
  });

  it('marks edits pending and whitespace-only title changes as clean', () => {
    const edited = run(
      { type: 'loaded', note: note() },
      { type: 'edited', content: 'Body!' }
    );
    expect(ready(edited).saveStatus).toBe('pending');
    const trailing = run(
      { type: 'loaded', note: note() },
      { type: 'edited', title: 'Title  ' }
    );
    expect(isDirty(trailing, UNTITLED)).toBe(false);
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
