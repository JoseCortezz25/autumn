import { useEffect, useState } from 'react';
import { getMeetingRecordingLevel } from '../api/meeting-client';

/** About 9 readings per second: enough for a smooth meter, cheap for IPC. */
export const LEVEL_POLL_INTERVAL_MS = 110;

/**
 * Polls the recording's voice-meter level (0..1) while `isActive`. Stops polling
 * when inactive; the caller decides what a flat meter looks like. A failed read
 * is treated as silence, since the meter is cosmetic.
 */
export function useMeetingLevel(meetingId: string, isActive: boolean): number {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    let isCancelled = false;
    let isRequestPending = false;

    async function sample() {
      // Skip a tick while the previous read is still in flight, so reads never queue up.
      if (isRequestPending) {
        return;
      }
      isRequestPending = true;
      try {
        const reading = await getMeetingRecordingLevel(meetingId);
        if (!isCancelled) {
          setLevel(reading.level);
        }
      } catch {
        if (!isCancelled) {
          setLevel(0);
        }
      } finally {
        isRequestPending = false;
      }
    }

    const timer = setInterval(() => void sample(), LEVEL_POLL_INTERVAL_MS);
    return () => {
      isCancelled = true;
      clearInterval(timer);
    };
  }, [meetingId, isActive]);

  return level;
}
