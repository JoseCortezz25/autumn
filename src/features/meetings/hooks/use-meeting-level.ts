import { useEffect, useState } from 'react';
import { getMeetingRecordingLevel } from '../api/meeting-client';
import { EMPTY_TRACK_LEVELS, pushTrackLevels } from '../model/voice-meter';
import type { TrackLevelHistory } from '../model/voice-meter';

/** The meters' recent readings plus the latest call-audio silence report. */
export interface MeetingLevels {
  history: TrackLevelHistory;
  /** The call audio is exact digital silence (see `withSystemAudioSilence`). */
  isSystemAudioSilent: boolean;
}

const EMPTY_LEVELS: MeetingLevels = {
  history: EMPTY_TRACK_LEVELS,
  isSystemAudioSilent: false
};

/** About 9 readings per second: enough for a smooth meter, cheap for IPC. */
export const LEVEL_POLL_INTERVAL_MS = 110;

const SILENCE = {
  microphone: 0,
  system: null,
  isSystemAudioSilent: false
} as const;

/**
 * Polls the recording's per-track levels (0..1) while `isActive` and returns
 * the recent readings of each track, oldest first (see `pushTrackLevels`),
 * with the latest read's call-audio silence report.
 * Every tick adds a reading, so the meters keep scrolling through silence.
 * Stops polling when inactive and starts the next run from empty histories. A
 * failed read is treated as silence, since the meters are cosmetic.
 */
export function useMeetingLevel(
  meetingId: string,
  isActive: boolean
): MeetingLevels {
  const [levels, setLevels] = useState<MeetingLevels>(EMPTY_LEVELS);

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
          setLevels(current => ({
            history: pushTrackLevels(current.history, reading),
            isSystemAudioSilent: reading.isSystemAudioSilent
          }));
        }
      } catch {
        if (!isCancelled) {
          setLevels(current => ({
            history: pushTrackLevels(current.history, SILENCE),
            isSystemAudioSilent: current.isSystemAudioSilent
          }));
        }
      } finally {
        isRequestPending = false;
      }
    }

    const timer = setInterval(() => void sample(), LEVEL_POLL_INTERVAL_MS);
    return () => {
      isCancelled = true;
      clearInterval(timer);
      setLevels(EMPTY_LEVELS);
    };
  }, [meetingId, isActive]);

  return levels;
}
