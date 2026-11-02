import { useEffect, useRef, useState } from 'react';
import {
  pauseMeetingRecording,
  resumeMeetingRecording,
  startMeetingRecording,
  stopMeetingRecording,
  toggleMeetingMute
} from '../api/meeting-client';
import type { MeetingDto } from '../api/meeting.contracts';

const CLOCK_TICK_MS = 1000;

export interface MeetingRecording {
  isPending: boolean;
  /** Current time, refreshed every second while the timer runs. */
  now: number;
  start: () => Promise<MeetingDto>;
  pause: () => Promise<MeetingDto>;
  resume: () => Promise<MeetingDto>;
  toggleMute: () => Promise<MeetingDto>;
  stop: () => Promise<MeetingDto>;
}

/**
 * Recording commands for one meeting. The clock ticks only while `isRunning`
 * (a running segment), so the displayed time freezes during pause.
 */
export function useMeetingRecording(
  meetingId: string,
  isRunning: boolean
): MeetingRecording {
  const [isPending, setIsPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [isRunning]);

  async function run(
    command: (id: string) => Promise<MeetingDto>
  ): Promise<MeetingDto> {
    // A ref guards double activation before React re-renders the disabled state.
    if (inFlightRef.current) {
      throw new Error('A recording command is already in progress.');
    }
    inFlightRef.current = true;
    setIsPending(true);
    try {
      return await command(meetingId);
    } finally {
      inFlightRef.current = false;
      setIsPending(false);
    }
  }

  return {
    isPending,
    now,
    start: () => run(startMeetingRecording),
    pause: () => run(pauseMeetingRecording),
    resume: () => run(resumeMeetingRecording),
    toggleMute: () => run(toggleMeetingMute),
    stop: () => run(stopMeetingRecording)
  };
}
