import { useRef, useState } from 'react';
import {
  pauseMeetingRecording,
  resumeMeetingRecording,
  startMeetingRecording,
  stopMeetingRecording,
  toggleMeetingMute
} from '../api/meeting-client';
import type {
  AudioSource,
  MeetingDto,
  MeetingKind
} from '../api/meeting.contracts';

export interface MeetingRecording {
  isPending: boolean;
  /** Starts recording as `kind` (in person: microphone only; virtual: both tracks). */
  start: (kind: MeetingKind) => Promise<MeetingDto>;
  pause: () => Promise<MeetingDto>;
  resume: () => Promise<MeetingDto>;
  /** Mutes or unmutes one track; the other keeps recording. */
  toggleMute: (source: AudioSource) => Promise<MeetingDto>;
  stop: () => Promise<MeetingDto>;
}

/**
 * Recording commands for one meeting. The elapsed time lives in
 * `useMeetingClock`, so its ticks never re-render the caller.
 */
export function useMeetingRecording(meetingId: string): MeetingRecording {
  const [isPending, setIsPending] = useState(false);
  const inFlightRef = useRef(false);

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
    start: (kind: MeetingKind) => run(id => startMeetingRecording(id, kind)),
    pause: () => run(pauseMeetingRecording),
    resume: () => run(resumeMeetingRecording),
    toggleMute: (source: AudioSource) =>
      run(id => toggleMeetingMute(id, source)),
    stop: () => run(stopMeetingRecording)
  };
}
