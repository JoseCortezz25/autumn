import { MEETING_STATUSES } from '../api/meeting.contracts';
import type { MeetingStatus } from '../api/meeting.contracts';

/** Bars of the voice meter, left to right. Weights shape a centred profile. */
const BAR_WEIGHTS = [
  0.4, 0.55, 0.7, 0.8, 0.9, 1, 0.95, 0.85, 1, 0.9, 0.8, 0.7, 0.55, 0.4
] as const;

export const VOICE_METER_BAR_COUNT = BAR_WEIGHTS.length;

/** The meter reacts only while the microphone is written: recording and not muted. */
export function isVoiceMeterLive(
  status: MeetingStatus,
  isMuted: boolean
): boolean {
  return status === MEETING_STATUSES.recording && !isMuted;
}

/** Clamps to 0..1; non-finite input (NaN, infinities) reads as 0. */
export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Bar heights (0..1) for a microphone level (0..1). The square root lifts quiet
 * speech so it is visible; each bar scales the shared level by its weight.
 * Level 0 gives flat bars.
 */
export function voiceMeterBars(level: number): number[] {
  const shaped = Math.sqrt(clampUnit(level));
  return BAR_WEIGHTS.map(weight => clampUnit(shaped * weight));
}
