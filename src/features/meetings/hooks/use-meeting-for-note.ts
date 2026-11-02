import { useEffect, useRef, useState } from 'react';
import type { UnlistenFn } from '@/shared/ipc/client';
import { getMeetingForNote, onMeetingChanged } from '../api/meeting-client';
import type { MeetingDetailDto, MeetingDto } from '../api/meeting.contracts';

export interface MeetingForNote {
  detail: MeetingDetailDto | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
  /** Applies a meeting returned by a recording command. */
  applyMeeting: (meeting: MeetingDto) => void;
}

/** The meeting of a meeting note, with its transcript segments. */
export function useMeetingForNote(noteId: string): MeetingForNote {
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const requestTokenRef = useRef(0);

  async function refresh(): Promise<void> {
    const token = ++requestTokenRef.current;
    const result = await getMeetingForNote(noteId);
    if (token === requestTokenRef.current) {
      setDetail(result);
      setIsLoading(false);
    }
  }

  useEffect(() => {
    setIsLoading(true);
    void refresh().catch(() => setIsLoading(false));
  }, [noteId]);

  // The floating popup changes the meeting in its own window. Re-read the stored
  // meeting on every change, so the page never keeps showing a stopped recording.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    onMeetingChanged(() => {
      void refreshRef.current().catch(() => undefined);
    })
      .then(dispose => {
        if (isCancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(() => {
        // Without the event channel the page still works; it re-reads after its own commands.
      });
    return () => {
      isCancelled = true;
      unlisten?.();
    };
  }, []);

  function applyMeeting(meeting: MeetingDto): void {
    requestTokenRef.current += 1;
    setDetail(current => (current ? { ...current, meeting } : current));
  }

  return { detail, isLoading, refresh, applyMeeting };
}
