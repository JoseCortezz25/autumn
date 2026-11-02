import { useEffect, useState } from 'react';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getMeeting } from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';

export const MEETING_POLL_INTERVAL_MS = 1000;

export interface MeetingPolling {
  meeting: MeetingDto | null;
  /** Applies a meeting returned by a command, so the view does not wait for the next poll. */
  applyMeeting: (meeting: MeetingDto) => void;
  /** True once the meeting no longer exists. */
  isGone: boolean;
}

/** Reads the stored meeting every second; the popup has no push event for it. */
export function useMeetingPolling(meetingId: string): MeetingPolling {
  const [meeting, setMeeting] = useState<MeetingDto | null>(null);
  const [isGone, setIsGone] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    async function poll() {
      try {
        const next = await getMeeting(meetingId);
        if (!isCancelled) {
          setMeeting(next);
        }
      } catch (error: unknown) {
        if (!isCancelled && toAppError(error).code === ERROR_CODES.notFound) {
          setIsGone(true);
        }
      }
    }

    void poll();
    const timer = setInterval(() => void poll(), MEETING_POLL_INTERVAL_MS);
    return () => {
      isCancelled = true;
      clearInterval(timer);
    };
  }, [meetingId]);

  return { meeting, applyMeeting: setMeeting, isGone };
}
