import { useEffect, useRef, useState } from 'react';
import { getNote, setNoteIcon, updateNote } from '../api/note-client';
import type { NoteDto } from '../api/note.contracts';
import { createDebouncedAction } from '../model/debounce';
import type { DebouncedAction } from '../model/debounce';
import {
  INITIAL_NOTE_DOCUMENT,
  SAVE_STATUSES,
  hasUnsavedChanges,
  isDirty,
  reduceNoteDocument,
  saveRequestOf
} from '../model/note-document';
import type {
  NoteDocumentAction,
  NoteDocumentState
} from '../model/note-document';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { noteMessages } from '../messages';
import { useNotesChanged } from './use-notes-changed';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { hasErrorCode, toAppError } from '@/shared/ipc/app-error';
import { getSharedErrorMessage } from '@/shared/i18n/messages';

export const AUTOSAVE_DELAY_MS = 600;

/** Saves chained by one flush (an edit can land while a save is in flight). */
const MAX_FLUSH_ROUNDS = 3;

export interface NoteDocumentCallbacks {
  /** A save committed (title/content may have changed in the sidebar). */
  onSaved: (note: NoteDto) => void;
  /** The note was deleted (here or elsewhere). */
  onMissing: () => void;
}

export interface NoteDocument {
  state: NoteDocumentState;
  /** Updates the title input only; it is saved when committed (`flush`). */
  editTitle: (title: string) => void;
  /** Updates the body; autosaved after `AUTOSAVE_DELAY_MS`. */
  editContent: (content: string) => void;
  /**
   * Commits the title and saves now (title blur/Enter, content blur, mode
   * switch, leaving the note).
   */
  flush: () => void;
  /**
   * Like `flush`, and resolves once nothing is left to send: `true` when
   * every edit is saved, `false` when a save failed, hit a conflict or the
   * note is gone.
   */
  save: () => Promise<boolean>;
  /** Updates or clears the note's icon/color (metadata only, no version bump). */
  setIcon: (icon: string | null, iconColor: string | null) => Promise<void>;
  dismissNotice: () => void;
}

const UNTITLED = noteMessages.untitled;

/**
 * Loads one note and autosaves its draft with optimistic concurrency.
 * Mount one instance per note (`key={noteId}`); unmounting commits the title
 * and flushes edits. Title changes are saved only when committed, so typing a
 * new title never renames through intermediate titles.
 */
export function useNoteDocument(
  noteId: string,
  callbacks: NoteDocumentCallbacks
): NoteDocument {
  const [state, setState] = useState<NoteDocumentState>(INITIAL_NOTE_DOCUMENT);
  const stateRef = useRef<NoteDocumentState>(INITIAL_NOTE_DOCUMENT);
  const callbacksRef = useRef(callbacks);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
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

  async function runSave(): Promise<void> {
    const current = stateRef.current;
    if (current.kind !== 'ready') {
      return;
    }
    apply({ type: 'saveStarted' });
    try {
      const note = await updateNote({ noteId, ...saveRequestOf(current) });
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
    }
  }

  /** Starts a save when there is something to send and none is in flight. */
  function save(): Promise<void> {
    if (inFlightSaveRef.current) {
      return inFlightSaveRef.current;
    }
    if (!isDirty(stateRef.current)) {
      return Promise.resolve();
    }
    const run = runSave().finally(() => {
      inFlightSaveRef.current = null;
      // Edits that arrived during the save get their own autosave; a failed
      // save waits for the next edit or flush instead of retrying in a loop.
      const after = stateRef.current;
      if (
        after.kind === 'ready' &&
        after.saveStatus === SAVE_STATUSES.pending &&
        isDirty(after)
      ) {
        getDebouncer().schedule();
      }
    });
    inFlightSaveRef.current = run;
    return run;
  }

  /** Commits the title and saves until nothing is left (bounded rounds). */
  async function flushNow(): Promise<void> {
    debouncerRef.current?.cancel();
    apply({ type: 'titleCommitted' });
    for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
      const inFlight = inFlightSaveRef.current;
      if (inFlight) {
        await inFlight;
      } else if (isDirty(stateRef.current)) {
        await save();
        const after = stateRef.current;
        if (
          after.kind !== 'ready' ||
          after.saveStatus === SAVE_STATUSES.error
        ) {
          return;
        }
      } else {
        return;
      }
      debouncerRef.current?.cancel();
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
    // Closing or hiding the window flushes the open note (see `pendingEdits`).
    const unregister = pendingEdits.register(flushNow);
    return () => {
      isCancelled = true;
      unregister();
      // Never drop unsent edits when switching notes or unmounting: leaving
      // the note commits its title. The save stays tracked so a window close
      // right after the switch still waits for it.
      pendingEdits.track(flushNow());
    };
    // `flushNow` and `apply` only read refs, so the note id is the only dependency.
  }, [noteId]);

  useNotesChanged(() => {
    const current = stateRef.current;
    if (
      current.kind !== 'ready' ||
      hasUnsavedChanges(current, UNTITLED) ||
      inFlightSaveRef.current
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
    // Only content can make the document dirty here: a title edit waits for
    // its commit, so the debounce never saves an intermediate title.
    if (isDirty(stateRef.current)) {
      getDebouncer().schedule();
    }
  }

  async function updateIcon(
    icon: string | null,
    iconColor: string | null
  ): Promise<void> {
    try {
      const note = await setNoteIcon({ noteId, icon, iconColor });
      apply({ type: 'metadataUpdated', note });
      callbacksRef.current.onSaved(note);
    } catch (error: unknown) {
      if (hasErrorCode(error, ERROR_CODES.notFound)) {
        apply({ type: 'missing' });
        callbacksRef.current.onMissing();
      }
    }
  }

  return {
    state,
    editTitle: title => edit({ title }),
    editContent: content => edit({ content }),
    flush: () => {
      void flushNow();
    },
    save: async () => {
      await flushNow();
      const after = stateRef.current;
      return (
        after.kind === 'ready' &&
        after.saveStatus !== SAVE_STATUSES.error &&
        !isDirty(after) &&
        !hasUnsavedChanges(after, UNTITLED)
      );
    },
    setIcon: updateIcon,
    dismissNotice: () => apply({ type: 'noticeDismissed' })
  };
}
