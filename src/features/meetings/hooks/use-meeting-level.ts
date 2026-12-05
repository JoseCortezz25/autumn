import { createRef, useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { getMeetingRecordingLevel } from '../api/meeting-client';
import type { MeetingLevelDto } from '../api/meeting.contracts';
import { combinedLevel } from '../model/voice-meter';
import type { VoiceMeterChannel, VoiceMeterHandle } from '../model/voice-meter';

/** About 9 readings per second: enough for a smooth meter, cheap for IPC. */
export const LEVEL_POLL_INTERVAL_MS = 110;

export type VoiceMeterRefs = Readonly<
  Record<VoiceMeterChannel, RefObject<VoiceMeterHandle | null>>
>;

/** The meters to feed plus the latest call-audio silence report. */
export interface MeetingLevels {
  /** Attach each to the matching `MeetingTrackMeter` (`ref`). */
  meters: VoiceMeterRefs;
  /** The call audio is exact digital silence (see `withSystemAudioSilence`). */
  isSystemAudioSilent: boolean;
}

const SILENCE: MeetingLevelDto = {
  microphone: 0,
  system: null,
  isSystemAudioSilent: false
};

/**
 * Polls the recording's per-track levels (0..1) while `isActive` and pushes
 * each reading straight into the attached meters, so a reading never
 * re-renders a component. Only the call-audio silence report is React state,
 * and it changes rarely (React skips equal values). Reads are skipped while
 * the document is hidden. A failed read is treated as silence, since the
 * meters are cosmetic. A meter that is not mounted simply misses readings.
 */
export function useMeetingLevel(
  meetingId: string,
  isActive: boolean
): MeetingLevels {
  // Stable for the component's life, so meters never re-attach.
  const [meters] = useState<VoiceMeterRefs>(() => ({
    microphone: createRef<VoiceMeterHandle>(),
    system: createRef<VoiceMeterHandle>(),
    combined: createRef<VoiceMeterHandle>()
  }));
  const [isSystemAudioSilent, setIsSystemAudioSilent] = useState(false);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    let isCancelled = false;
    let isRequestPending = false;

    const { microphone, system, combined } = meters;

    function feed(reading: MeetingLevelDto) {
      microphone.current?.push(reading.microphone);
      system.current?.push(reading.system ?? 0);
      combined.current?.push(combinedLevel(reading));
    }

    async function sample() {
      // Skip a tick while the previous read is in flight or nothing is shown.
      if (isRequestPending || document.hidden) {
        return;
      }
      isRequestPending = true;
      try {
        const reading = await getMeetingRecordingLevel(meetingId);
        if (!isCancelled) {
          feed(reading);
          setIsSystemAudioSilent(reading.isSystemAudioSilent);
        }
      } catch {
        if (!isCancelled) {
          feed(SILENCE);
        }
      } finally {
        isRequestPending = false;
      }
    }

    const timer = setInterval(() => void sample(), LEVEL_POLL_INTERVAL_MS);
    return () => {
      isCancelled = true;
      clearInterval(timer);
      microphone.current?.clear();
      system.current?.clear();
      combined.current?.clear();
      setIsSystemAudioSilent(false);
    };
  }, [meetingId, isActive, meters]);

  return { meters, isSystemAudioSilent };
}
