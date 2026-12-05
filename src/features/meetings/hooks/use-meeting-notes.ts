import { useEffect, useRef, useSyncExternalStore } from 'react';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { updateMeetingNotes } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';
import { MAX_MEETING_NOTES_BYTES } from '../api/meeting.contracts';
import { createMeetingNotesDrafts } from '../model/meeting-notes-drafts';
import type { MeetingNotesIssue } from '../model/meeting-notes-drafts';

export { MEETING_NOTES_ISSUES } from '../model/meeting-notes-drafts';
export type { MeetingNotesIssue } from '../model/meeting-notes-drafts';

/** Autosave delay of the mini notes (same as the note body). */
const SAVE_DELAY_MS = 600;

/** The session's unsaved meeting notes (see `meeting-notes-drafts.ts`). */
export const meetingNotesDrafts = createMeetingNotesDrafts<MeetingDto>({
  save: updateMeetingNotes,
  isConflict: error => hasErrorCode(error, ERROR_CODES.conflict),
  isGone: error => hasErrorCode(error, ERROR_CODES.notFound),
  maxBytes: MAX_MEETING_NOTES_BYTES,
  delayMs: SAVE_DELAY_MS
});

// Closing or hiding the window saves every draft, mounted or not: a draft
// whose save failed after its block went away is retried there.
pendingEdits.register(() => meetingNotesDrafts.flushAll());

export interface MeetingNotes {
  /** What the field shows: the unsaved draft, or the stored notes. */
  text: string;
  issue: MeetingNotesIssue | null;
  /** Typed text not saved yet, with nothing in its way (a save is due). */
  isSaving: boolean;
  onChange: (text: string) => void;
  /** Saves the unsaved draft now (blur). */
  flush: () => void;
  /** Drops the draft and re-reads the stored notes (after a conflict). */
  reload: () => void;
}

/**
 * The meeting's own notes with debounced autosave, guarded by
 * `notesVersion`. A save hands the stored meeting to `onSaved`, so the block
 * shows it (and an older re-read cannot replace it). Leaving the block saves
 * the draft; a draft that cannot be saved is kept for the session and shown
 * again with its issue.
 */
export function useMeetingNotes(
  meeting: MeetingDto,
  onSaved: (meeting: MeetingDto) => void,
  onReload: () => void
): MeetingNotes {
  const meetingId = meeting.id;
  const draft = useSyncExternalStore(
    listener => meetingNotesDrafts.subscribe(meetingId, listener),
    () => meetingNotesDrafts.draft(meetingId)
  );
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  useEffect(() => {
    const stop = meetingNotesDrafts.onSaved(meetingId, saved =>
      onSavedRef.current(saved)
    );
    return () => {
      stop();
      void meetingNotesDrafts.flush(meetingId);
    };
  }, [meetingId]);

  return {
    text: draft?.text ?? meeting.notes,
    issue: draft?.issue ?? null,
    isSaving: draft !== undefined && draft.issue === null,
    onChange: text =>
      meetingNotesDrafts.edit(meetingId, text, meeting.notesVersion),
    flush: () => void meetingNotesDrafts.flush(meetingId),
    reload: () => {
      meetingNotesDrafts.reload(meetingId);
      onReload();
    }
  };
}
