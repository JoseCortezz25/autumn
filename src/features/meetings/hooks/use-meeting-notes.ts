import { useEffect, useSyncExternalStore } from 'react';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { updateMeetingNotes } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';
import { MAX_MEETING_NOTES_BYTES } from '../api/meeting.contracts';
import { createMeetingNotesDrafts } from '../model/meeting-notes-drafts';
import type {
  MeetingNotesEntry,
  MeetingNotesIssue
} from '../model/meeting-notes-drafts';

export { MEETING_NOTES_ISSUES } from '../model/meeting-notes-drafts';
export type { MeetingNotesIssue } from '../model/meeting-notes-drafts';

/** Autosave delay of the mini notes (same as the note body). */
const SAVE_DELAY_MS = 600;

/** The session's unsaved meeting notes (see `meeting-notes-drafts.ts`). */
export const meetingNotesDrafts = createMeetingNotesDrafts({
  save: updateMeetingNotes,
  isConflict: error => hasErrorCode(error, ERROR_CODES.conflict),
  maxBytes: MAX_MEETING_NOTES_BYTES,
  delayMs: SAVE_DELAY_MS
});

export interface MeetingNotes {
  /** What the field shows: the unsaved draft, or the newest stored notes. */
  text: string;
  issue: MeetingNotesIssue | null;
  onChange: (text: string) => void;
  /** Saves the unsaved draft now (blur). */
  flush: () => void;
  /** Drops the draft and re-reads the stored notes (after a conflict). */
  reload: () => void;
}

/** The newest notes known: the stored ones, or a newer save of this session. */
function shownNotes(
  meeting: MeetingDto,
  entry: MeetingNotesEntry | undefined
): { notes: string; notesVersion: number } {
  const saved = entry?.saved;
  return saved && saved.notesVersion > meeting.notesVersion
    ? saved
    : { notes: meeting.notes, notesVersion: meeting.notesVersion };
}

/**
 * The meeting's own notes with debounced autosave, guarded by
 * `notesVersion`. Closing or hiding the window saves them (see
 * `pendingEdits`), and leaving the block saves them too; a draft that cannot
 * be saved is kept for the session and shown again with its issue.
 */
export function useMeetingNotes(
  meeting: MeetingDto,
  onReload: () => void
): MeetingNotes {
  const meetingId = meeting.id;
  const entry = useSyncExternalStore(
    listener => meetingNotesDrafts.subscribe(meetingId, listener),
    () => meetingNotesDrafts.entry(meetingId)
  );

  useEffect(() => {
    const unregister = pendingEdits.register(() =>
      meetingNotesDrafts.flush(meetingId)
    );
    return () => {
      unregister();
      pendingEdits.track(meetingNotesDrafts.flush(meetingId));
    };
  }, [meetingId]);

  const shown = shownNotes(meeting, entry);
  return {
    text: entry?.draft?.text ?? shown.notes,
    issue: entry?.draft?.issue ?? null,
    onChange: text =>
      meetingNotesDrafts.edit(meetingId, text, shown.notesVersion),
    flush: () => void meetingNotesDrafts.flush(meetingId),
    reload: () => {
      meetingNotesDrafts.reload(meetingId);
      onReload();
    }
  };
}
