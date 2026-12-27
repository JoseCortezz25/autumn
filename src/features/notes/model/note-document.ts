import type { NoteDto } from '../api/note.contracts';

/**
 * Pure state machine for the open note: the last saved snapshot, the unsent
 * draft, and the autosave status. The hook owns timers and IPC; this module
 * owns every transition so it can be unit-tested.
 *
 * The title has two layers. `draftTitle` is what the input shows while typing;
 * `committedTitle` is what saves send. A title is committed only on an explicit
 * commit (blur, Enter, switching notes, closing or hiding the window), never by
 * the content autosave: a rename rewrites `[[links]]` in other notes, so
 * intermediate titles typed on the way to the final one must never be saved
 * (one could collide with another note's title and stop the propagation).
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
      /** Normalized title the next save sends (see the module comment). */
      committedTitle: string;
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
  | { type: 'titleCommitted' }
  | { type: 'saveStarted' }
  | { type: 'saveSucceeded'; note: NoteDto }
  | { type: 'saveFailed'; errorCode: string }
  | { type: 'conflictResolved'; note: NoteDto }
  | { type: 'externalUpdate'; note: NoteDto }
  | { type: 'metadataUpdated'; note: NoteDto }
  | { type: 'noticeDismissed' };

export const INITIAL_NOTE_DOCUMENT: NoteDocumentState = { kind: 'loading' };

/** Title as the backend will store it: trimmed, falling back to `untitled`. */
export function normalizeTitle(draftTitle: string, untitled: string): string {
  const trimmed = draftTitle.trim();
  return trimmed.length > 0 ? trimmed : untitled;
}

/**
 * There is something to send: committed title or content differ from the
 * stored note. An uncommitted title alone is not dirty (it is never saved).
 */
export function isDirty(state: NoteDocumentState): boolean {
  if (state.kind !== 'ready') {
    return false;
  }
  return (
    state.committedTitle !== state.saved.title ||
    state.draftContent !== state.saved.content
  );
}

/** The title input holds a change that has not been committed yet. */
export function hasUncommittedTitle(
  state: NoteDocumentState,
  untitled: string
): boolean {
  return (
    state.kind === 'ready' &&
    normalizeTitle(state.draftTitle, untitled) !== state.committedTitle
  );
}

/** Any edit the stored note does not reflect yet (committed or not). */
export function hasUnsavedChanges(
  state: NoteDocumentState,
  untitled: string
): boolean {
  return isDirty(state) || hasUncommittedTitle(state, untitled);
}

/** Fields of the next `update_note` call: never the uncommitted draft title. */
export function saveRequestOf(state: ReadyNoteDocument): {
  title: string;
  content: string;
  expectedVersion: number;
} {
  return {
    title: state.committedTitle,
    content: state.draftContent,
    expectedVersion: state.saved.version
  };
}

function statusAfterEdit(
  previous: ReadyNoteDocument,
  next: ReadyNoteDocument,
  untitled: string
): SaveStatus {
  if (previous.saveStatus === SAVE_STATUSES.saving) {
    return SAVE_STATUSES.saving;
  }
  if (hasUnsavedChanges(next, untitled)) {
    return SAVE_STATUSES.pending;
  }
  return previous.saveStatus === SAVE_STATUSES.pending
    ? SAVE_STATUSES.saved
    : previous.saveStatus;
}

function readyFrom(
  note: NoteDto,
  hasConflictNotice: boolean
): ReadyNoteDocument {
  return {
    kind: 'ready',
    saved: note,
    draftTitle: note.title,
    committedTitle: note.title,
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
      return { ...next, saveStatus: statusAfterEdit(state, next, untitled) };
    }
    case 'titleCommitted': {
      const committedTitle = normalizeTitle(state.draftTitle, untitled);
      if (committedTitle === state.committedTitle) {
        return state;
      }
      const next: ReadyNoteDocument = { ...state, committedTitle };
      return { ...next, saveStatus: statusAfterEdit(state, next, untitled) };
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
        saveStatus: hasUnsavedChanges(next, untitled)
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
    case 'metadataUpdated': {
      return {
        ...state,
        saved: {
          ...state.saved,
          icon: action.note.icon,
          iconColor: action.note.iconColor,
          pinnedAt: action.note.pinnedAt
        }
      };
    }
    case 'externalUpdate': {
      const metadataChanged =
        action.note.icon !== state.saved.icon ||
        action.note.iconColor !== state.saved.iconColor ||
        action.note.pinnedAt !== state.saved.pinnedAt;
      // Never clobber unsent edits; a later save will surface a conflict instead.
      const isBusy =
        hasUnsavedChanges(state, untitled) ||
        state.saveStatus === SAVE_STATUSES.saving;
      if (action.note.version === state.saved.version) {
        if (!metadataChanged) {
          return state;
        }
        return {
          ...state,
          saved: {
            ...state.saved,
            icon: action.note.icon,
            iconColor: action.note.iconColor,
            pinnedAt: action.note.pinnedAt
          }
        };
      }
      if (isBusy) {
        return state;
      }
      return { ...readyFrom(action.note, false), saveStatus: state.saveStatus };
    }
    default:
      return state;
  }
}
