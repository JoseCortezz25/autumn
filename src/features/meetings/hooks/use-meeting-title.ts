import { useState } from 'react';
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

/** The meeting's own title, saved on commit like a note title. */
export function useMeetingTitle(
  meeting: MeetingDto,
  onSaved: (meeting: MeetingDto) => void
): MeetingTitle {
  const [typed, setTyped] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  function commit(): void {
    if (typed === null) {
      return;
    }
    const title = typed.trim();
    setTyped(null);
    if (title === '' || title === meeting.title) {
      return;
    }
    renameMeeting(meeting.id, title)
      .then(saved => {
        setHasFailed(false);
        onSaved(saved);
      })
      .catch(() => setHasFailed(true));
  }

  return {
    value: typed ?? meeting.title,
    hasFailed,
    onChange: setTyped,
    commit,
    cancel: () => setTyped(null)
  };
}
