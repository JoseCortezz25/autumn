import { useEffect, useState } from 'react';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds
} from '../model/recording-state';

const CLOCK_TICK_MS = 1000;

/**
 * The meeting's elapsed time as `mm:ss`. Ticks every second only while a
 * segment runs, so the time freezes during pause. Use it in the smallest
 * component that shows the time: each tick re-renders that component.
 */
export function useMeetingClock(meeting: {
  activeMs: number;
  runningSince: number | null;
}): string {
  const isRunning = meeting.runningSince !== null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [isRunning]);

  return formatElapsedTime(meetingElapsedMilliseconds(meeting, now));
}
