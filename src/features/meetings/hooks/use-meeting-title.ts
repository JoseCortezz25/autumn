import { useEffect, useRef, useState } from 'react';
import { hasErrorCode } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { renameMeeting } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';
import { createMeetingTitleDrafts } from '../model/meeting-title-drafts';

/** The session's renames (see `meeting-title-drafts.ts`). */
export const meetingTitleDrafts = createMeetingTitleDrafts(
  renameMeeting,
  error => hasErrorCode(error, ERROR_CODES.notFound)
);

// Closing or hiding the window waits for renames in flight and retries the
// titles whose rename failed, mounted or not.
pendingEdits.register(() => meetingTitleDrafts.flushAll());

export interface MeetingTitle {
  /** What the field shows: the title being typed, or the stored one. */
  value: string;
  hasFailed: boolean;
  onChange: (value: string) => void;
  /** Saves the typed title (blur, Enter); an empty one goes back to the stored title. */
  commit: () => void;
  /** Drops the typed title (Escape). */
  cancel: () => void;
}

/**
 * The meeting's own title, saved on commit like a note title. Closing or
 * hiding the window, and leaving the block, commit a typed title (see
 * `pendingEdits`). A rename that fails keeps the typed title, in the field
 * and for the session: the block shows it again when it mounts. A rename
 * that is not kept (the meeting is gone, or a newer title replaced it)
 * calls `onDropped`, so the caller reads the meeting again and shows what
 * is stored (or that it is missing).
 */
export function useMeetingTitle(
  meeting: MeetingDto,
  onSaved: (meeting: MeetingDto) => void,
  onDropped?: () => void
): MeetingTitle {
  const [typed, setTypedState] = useState<string | null>(
    () => meetingTitleDrafts.failed(meeting.id) ?? null
  );
  const [hasFailed, setHasFailed] = useState(
    () => meetingTitleDrafts.failed(meeting.id) !== undefined
  );
  const typedRef = useRef(typed);
  const isMountedRef = useRef(false);
  const latestRef = useRef({ meeting, onSaved, onDropped });

  useEffect(() => {
    latestRef.current = { meeting, onSaved, onDropped };
  });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  function setTyped(value: string | null): void {
    typedRef.current = value;
    setTypedState(value);
  }

  async function commitNow(): Promise<void> {
    const value = typedRef.current;
    if (value === null) {
      return;
    }
    setTyped(null);
    const { meeting: stored } = latestRef.current;
    const title = value.trim();
    if (title === '' || title === stored.title) {
      meetingTitleDrafts.drop(stored.id);
      setHasFailed(false);
      return;
    }
    const saved = await meetingTitleDrafts.commit(stored.id, title);
    if (!isMountedRef.current) {
      return;
    }
    if (saved) {
      setHasFailed(false);
      latestRef.current.onSaved(saved);
    } else if (meetingTitleDrafts.failed(stored.id) === undefined) {
      // Not kept: the meeting is gone, or a newer title replaced this one.
      setHasFailed(false);
      latestRef.current.onDropped?.();
    } else {
      setHasFailed(true);
      // Nothing typed since: show the title that was not saved.
      if (typedRef.current === null) {
        setTyped(value);
      }
    }
  }

  const commitRef = useRef(commitNow);
  useEffect(() => {
    commitRef.current = commitNow;
  });

  useEffect(() => {
    const unregister = pendingEdits.register(() => commitRef.current());
    return () => {
      unregister();
      // The rename is queued in `meetingTitleDrafts`, which the close flush awaits.
      void commitRef.current();
    };
  }, [meeting.id]);

  return {
    value: typed ?? meeting.title,
    hasFailed,
    onChange: setTyped,
    commit: () => void commitNow(),
    cancel: () => {
      meetingTitleDrafts.drop(meeting.id);
      setHasFailed(false);
      setTyped(null);
    }
  };
}
