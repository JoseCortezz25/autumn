import { useEffect, useState } from 'react';
import {
  formatElapsedTime,
  meetingElapsedMilliseconds
} from '../model/recording-state';

const CLOCK_TICK_MS = 1000;

/**
 * The meeting's elapsed time as `mm:ss`. Ticks every second only while a
 * segment runs and `isTicking` (the time is on screen), so the time freezes
 * during pause and costs nothing while hidden; it catches up on resume. Use
 * it in the smallest component that shows the time: each tick re-renders
 * that component.
 */
export function useMeetingClock(
  meeting: {
    activeMs: number;
    runningSince: number | null;
  },
  isTicking = true
): string {
  const isRunning = meeting.runningSince !== null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning || !isTicking) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [isRunning, isTicking]);

  return formatElapsedTime(meetingElapsedMilliseconds(meeting, now));
}
