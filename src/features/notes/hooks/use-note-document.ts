import { useEffect, useRef, useState } from 'react';
import { getNote, updateNote } from '../api/note-client';
import type { NoteDto } from '../api/note.contracts';
import { createDebouncedAction } from '../model/debounce';
import type { DebouncedAction } from '../model/debounce';
import {
  INITIAL_NOTE_DOCUMENT,
  SAVE_STATUSES,
  isDirty,
  normalizeTitle,
  reduceNoteDocument
} from '../model/note-document';
import type {
  NoteDocumentAction,
  NoteDocumentState
} from '../model/note-document';
import { noteMessages } from '../messages';
import { useNotesChanged } from './use-notes-changed';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { hasErrorCode, toAppError } from '@/shared/ipc/app-error';
import { getSharedErrorMessage } from '@/shared/i18n/messages';

export const AUTOSAVE_DELAY_MS = 600;

export interface NoteDocumentCallbacks {
  /** A save committed (title/content may have changed in the sidebar). */
  onSaved: (note: NoteDto) => void;
  /** The note was deleted (here or elsewhere). */
  onMissing: () => void;
}

export interface NoteDocument {
  state: NoteDocumentState;
  editTitle: (title: string) => void;
  editContent: (content: string) => void;
  /** Saves immediately if there are unsent edits (blur, switch). */
  flush: () => void;
  dismissNotice: () => void;
}

const UNTITLED = noteMessages.untitled;

/**
 * Loads one note and autosaves its draft with optimistic concurrency.
 * Mount one instance per note (`key={noteId}`); unmounting flushes edits.
 */
export function useNoteDocument(
  noteId: string,
  callbacks: NoteDocumentCallbacks
): NoteDocument {
  const [state, setState] = useState<NoteDocumentState>(INITIAL_NOTE_DOCUMENT);
  const stateRef = useRef<NoteDocumentState>(INITIAL_NOTE_DOCUMENT);
  const callbacksRef = useRef(callbacks);
  const isSavingRef = useRef(false);
  const debouncerRef = useRef<DebouncedAction | null>(null);

  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  function apply(action: NoteDocumentAction) {
    const next = reduceNoteDocument(stateRef.current, action, UNTITLED);
    stateRef.current = next;
    setState(next);
  }

  async function reloadAfterConflict() {
    try {
      apply({ type: 'conflictResolved', note: await getNote(noteId) });
    } catch (error: unknown) {
      if (hasErrorCode(error, ERROR_CODES.notFound)) {
        apply({ type: 'missing' });
        callbacksRef.current.onMissing();
      } else {
        apply({ type: 'saveFailed', errorCode: toAppError(error).code });
      }
    }
  }

  async function save(): Promise<void> {
    const current = stateRef.current;
    if (
      isSavingRef.current ||
      current.kind !== 'ready' ||
      !isDirty(current, UNTITLED)
    ) {
      return;
    }
    isSavingRef.current = true;
    apply({ type: 'saveStarted' });
    try {
      const note = await updateNote({
        noteId,
        title: normalizeTitle(current.draftTitle, UNTITLED),
        content: current.draftContent,
        expectedVersion: current.saved.version
      });
      apply({ type: 'saveSucceeded', note });
      callbacksRef.current.onSaved(note);
    } catch (error: unknown) {
      if (hasErrorCode(error, ERROR_CODES.conflict)) {
        await reloadAfterConflict();
      } else if (hasErrorCode(error, ERROR_CODES.notFound)) {
        apply({ type: 'missing' });
        callbacksRef.current.onMissing();
      } else {
        apply({ type: 'saveFailed', errorCode: toAppError(error).code });
      }
    } finally {
      isSavingRef.current = false;
    }
    const after = stateRef.current;
    if (after.kind === 'ready' && after.saveStatus === SAVE_STATUSES.pending) {
      getDebouncer().schedule();
    }
  }

  function getDebouncer(): DebouncedAction {
    if (!debouncerRef.current) {
      debouncerRef.current = createDebouncedAction(() => {
        void save();
      }, AUTOSAVE_DELAY_MS);
    }
    return debouncerRef.current;
  }

  useEffect(() => {
    let isCancelled = false;
    getNote(noteId)
      .then(note => {
        if (!isCancelled) {
          apply({ type: 'loaded', note });
        }
      })
      .catch((error: unknown) => {
        if (isCancelled) {
          return;
        }
        if (hasErrorCode(error, ERROR_CODES.notFound)) {
          apply({ type: 'missing' });
          callbacksRef.current.onMissing();
        } else {
          apply({
            type: 'loadFailed',
            errorMessage: getSharedErrorMessage(toAppError(error).code)
          });
        }
      });
    return () => {
      isCancelled = true;
      // Never drop unsent edits when switching notes or unmounting.
      debouncerRef.current?.cancel();
      void save();
    };
    // `save` and `apply` only read refs, so the note id is the only dependency.
  }, [noteId]);

  useNotesChanged(() => {
    const current = stateRef.current;
    if (
      current.kind !== 'ready' ||
      isDirty(current, UNTITLED) ||
      isSavingRef.current
    ) {
      return;
    }
    getNote(noteId)
      .then(note => apply({ type: 'externalUpdate', note }))
      .catch((error: unknown) => {
        if (hasErrorCode(error, ERROR_CODES.notFound)) {
          apply({ type: 'missing' });
          callbacksRef.current.onMissing();
        }
      });
  });

  function edit(change: { title?: string; content?: string }) {
    apply({ type: 'edited', ...change });
    const next = stateRef.current;
    if (next.kind === 'ready' && next.saveStatus === SAVE_STATUSES.pending) {
      getDebouncer().schedule();
    }
  }

  return {
    state,
    editTitle: title => edit({ title }),
    editContent: content => edit({ content }),
    flush: () => {
      debouncerRef.current?.cancel();
      void save();
    },
    dismissNotice: () => apply({ type: 'noticeDismissed' })
  };
}
