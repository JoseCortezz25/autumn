import { useEffect, useRef, useState } from 'react';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { updateMeetingNotes } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';
import { MAX_MEETING_NOTES_BYTES } from '../api/meeting.contracts';

/** Autosave delay of the mini notes (same as the note body). */
const SAVE_DELAY_MS = 600;

export const MEETING_NOTES_ISSUES = {
  /** The stored notes changed elsewhere since this block read them. */
  conflict: 'conflict',
  tooLong: 'tooLong',
  saveFailed: 'saveFailed'
} as const;

export type MeetingNotesIssue =
  (typeof MEETING_NOTES_ISSUES)[keyof typeof MEETING_NOTES_ISSUES];

export interface MeetingNotes {
  /** What the field shows: the unsent edit, or the stored notes. */
  text: string;
  issue: MeetingNotesIssue | null;
  onChange: (text: string) => void;
  /** Saves the unsent edit now (blur). */
  flush: () => void;
  /** Drops the unsent edit and shows the stored notes (after a conflict). */
  reload: () => void;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * The meeting's own notes with debounced autosave, guarded by
 * `notesVersion`. A conflict keeps the unsent text until the user reloads,
 * so an edit is never dropped silently.
 */
export function useMeetingNotes(
  meeting: MeetingDto,
  onSaved: (meeting: MeetingDto) => void,
  onReload: () => void
): MeetingNotes {
  const [draft, setDraft] = useState<string | null>(null);
  const [issue, setIssue] = useState<MeetingNotesIssue | null>(null);
  const draftRef = useRef<string | null>(null);
  const versionRef = useRef(meeting.notesVersion);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);
  const onSavedRef = useRef(onSaved);
  const meetingIdRef = useRef(meeting.id);

  useEffect(() => {
    onSavedRef.current = onSaved;
    meetingIdRef.current = meeting.id;
  });

  // A newer stored revision is adopted only while there is no unsent edit:
  // that edit was typed over the older notes (its save reports a conflict).
  useEffect(() => {
    if (draftRef.current === null) {
      versionRef.current = meeting.notesVersion;
    }
  }, [meeting.notesVersion]);

  function clearTimer(): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  async function save(): Promise<void> {
    clearTimer();
    const text = draftRef.current;
    if (text === null || isSavingRef.current) {
      return;
    }
    if (byteLength(text) > MAX_MEETING_NOTES_BYTES) {
      setIssue(MEETING_NOTES_ISSUES.tooLong);
      return;
    }
    isSavingRef.current = true;
    try {
      const saved = await updateMeetingNotes(
        meetingIdRef.current,
        text,
        versionRef.current
      );
      versionRef.current = saved.notesVersion;
      // Typed again while saving: keep that edit and save it next.
      if (draftRef.current === text) {
        draftRef.current = null;
        setDraft(null);
      } else {
        schedule();
      }
      setIssue(null);
      onSavedRef.current(saved);
    } catch (error: unknown) {
      setIssue(
        hasErrorCode(error, ERROR_CODES.conflict)
          ? MEETING_NOTES_ISSUES.conflict
          : MEETING_NOTES_ISSUES.saveFailed
      );
    } finally {
      isSavingRef.current = false;
    }
  }

  function schedule(): void {
    clearTimer();
    timerRef.current = setTimeout(() => void save(), SAVE_DELAY_MS);
  }

  function onChange(text: string): void {
    draftRef.current = text;
    setDraft(text);
    if (issue !== MEETING_NOTES_ISSUES.conflict) {
      schedule();
    }
  }

  function flush(): void {
    if (issue !== MEETING_NOTES_ISSUES.conflict) {
      void save();
    }
  }

  function reload(): void {
    clearTimer();
    draftRef.current = null;
    setDraft(null);
    setIssue(null);
    // Re-reads the stored notes; their revision is adopted when they arrive.
    onReload();
  }

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  // Unmounting (block removed, note switched) sends the unsent edit.
  useEffect(
    () => () => {
      if (draftRef.current !== null) {
        void saveRef.current();
      }
    },
    []
  );

  return {
    text: draft ?? meeting.notes,
    issue,
    onChange,
    flush,
    reload
  };
}
