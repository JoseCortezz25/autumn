import { useEffect, useRef, useState } from 'react';
import { pendingEdits } from '@/shared/editing/pending-edits';
import { renameMeeting } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';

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
 * `pendingEdits`). A rename that fails keeps the typed title in the field.
 */
export function useMeetingTitle(
  meeting: MeetingDto,
  onSaved: (meeting: MeetingDto) => void
): MeetingTitle {
  const [typed, setTypedState] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const typedRef = useRef<string | null>(null);
  const latestRef = useRef({ meeting, onSaved });

  useEffect(() => {
    latestRef.current = { meeting, onSaved };
  });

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
      return;
    }
    try {
      const saved = await renameMeeting(stored.id, title);
      setHasFailed(false);
      latestRef.current.onSaved(saved);
    } catch {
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
      pendingEdits.track(commitRef.current());
    };
  }, [meeting.id]);

  return {
    value: typed ?? meeting.title,
    hasFailed,
    onChange: setTyped,
    commit: () => void commitNow(),
    cancel: () => setTyped(null)
  };
}
