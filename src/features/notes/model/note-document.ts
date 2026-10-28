import type { NoteDto } from '../api/note.contracts';

/**
 * Pure state machine for the open note: the last saved snapshot, the unsent
 * draft, and the autosave status. The hook owns timers and IPC; this module
 * owns every transition so it can be unit-tested.
 */

export const SAVE_STATUSES = {
  idle: 'idle',
  pending: 'pending',
  saving: 'saving',
  saved: 'saved',
  error: 'error'
} as const;

export type SaveStatus = (typeof SAVE_STATUSES)[keyof typeof SAVE_STATUSES];

export type NoteDocumentState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'loadFailed'; errorMessage: string }
  | {
      kind: 'ready';
      saved: NoteDto;
      draftTitle: string;
      draftContent: string;
      saveStatus: SaveStatus;
      saveErrorCode: string | null;
      hasConflictNotice: boolean;
    };

export type ReadyNoteDocument = Extract<NoteDocumentState, { kind: 'ready' }>;

export type NoteDocumentAction =
  | { type: 'loaded'; note: NoteDto }
  | { type: 'loadFailed'; errorMessage: string }
  | { type: 'missing' }
  | { type: 'edited'; title?: string; content?: string }
  | { type: 'saveStarted' }
  | { type: 'saveSucceeded'; note: NoteDto }
  | { type: 'saveFailed'; errorCode: string }
  | { type: 'conflictResolved'; note: NoteDto }
  | { type: 'externalUpdate'; note: NoteDto }
  | { type: 'noticeDismissed' };

export const INITIAL_NOTE_DOCUMENT: NoteDocumentState = { kind: 'loading' };

/** Title as the backend will store it: trimmed, falling back to `untitled`. */
export function normalizeTitle(draftTitle: string, untitled: string): string {
  const trimmed = draftTitle.trim();
  return trimmed.length > 0 ? trimmed : untitled;
}

export function isDirty(state: NoteDocumentState, untitled: string): boolean {
  if (state.kind !== 'ready') {
    return false;
  }
  return (
    normalizeTitle(state.draftTitle, untitled) !== state.saved.title ||
    state.draftContent !== state.saved.content
  );
}

function readyFrom(
  note: NoteDto,
  hasConflictNotice: boolean
): ReadyNoteDocument {
  return {
    kind: 'ready',
    saved: note,
    draftTitle: note.title,
    draftContent: note.content,
    saveStatus: SAVE_STATUSES.idle,
    saveErrorCode: null,
    hasConflictNotice
  };
}

export function reduceNoteDocument(
  state: NoteDocumentState,
  action: NoteDocumentAction,
  untitled: string
): NoteDocumentState {
  switch (action.type) {
    case 'loaded':
      return readyFrom(action.note, false);
    case 'loadFailed':
      return { kind: 'loadFailed', errorMessage: action.errorMessage };
    case 'missing':
      return { kind: 'missing' };
    case 'conflictResolved':
      return readyFrom(action.note, true);
    case 'noticeDismissed':
      return state.kind === 'ready'
        ? { ...state, hasConflictNotice: false }
        : state;
    default:
      break;
  }

  if (state.kind !== 'ready') {
    return state;
  }

  switch (action.type) {
    case 'edited': {
      const next: ReadyNoteDocument = {
        ...state,
        draftTitle: action.title ?? state.draftTitle,
        draftContent: action.content ?? state.draftContent
      };
      const isNowDirty = isDirty(next, untitled);
      const saveStatus =
        state.saveStatus === SAVE_STATUSES.saving
          ? SAVE_STATUSES.saving
          : isNowDirty
            ? SAVE_STATUSES.pending
            : state.saveStatus === SAVE_STATUSES.pending
              ? SAVE_STATUSES.saved
              : state.saveStatus;
      return { ...next, saveStatus };
    }
    case 'saveStarted':
      return {
        ...state,
        saveStatus: SAVE_STATUSES.saving,
        saveErrorCode: null
      };
    case 'saveSucceeded': {
      const next: ReadyNoteDocument = { ...state, saved: action.note };
      return {
        ...next,
        saveStatus: isDirty(next, untitled)
          ? SAVE_STATUSES.pending
          : SAVE_STATUSES.saved
      };
    }
    case 'saveFailed':
      return {
        ...state,
        saveStatus: SAVE_STATUSES.error,
        saveErrorCode: action.errorCode
      };
    case 'externalUpdate': {
      // Never clobber unsent edits; a later save will surface a conflict instead.
      const isBusy =
        isDirty(state, untitled) || state.saveStatus === SAVE_STATUSES.saving;
      if (isBusy || action.note.version === state.saved.version) {
        return state;
      }
      return { ...readyFrom(action.note, false), saveStatus: state.saveStatus };
    }
    default:
      return state;
  }
}
