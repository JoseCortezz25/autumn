import { MEETING_STATUSES } from '../api/meeting.contracts';
import type { MeetingLevelDto, MeetingStatus } from '../api/meeting.contracts';
import type { SourceMutes } from './recording-state';

/**
 * The voice meter. Rust already reports a perceptual level (chunk RMS mapped
 * from -60 dBFS to 0 dBFS onto 0..1), so the meter draws it linearly. The
 * meter is a short scrolling history of slim bars, newest on the right; it is
 * drawn outside React (see `MeetingTrackMeter`), fed through a
 * `VoiceMeterHandle`, so a level reading never re-renders a component tree.
 */

/** Width of one bar, in CSS pixels. */
export const METER_BAR_WIDTH_PX = 3;
/** Space between two bars, in CSS pixels. */
export const METER_BAR_GAP_PX = 3;
/** Height of a silent bar: a flat row of short pills. */
export const METER_BAR_MIN_PX = 3;
/** A new bar scrolls in at this rate (about the level poll rate). */
export const METER_SAMPLE_INTERVAL_MS = 110;
/** Time constant of the rise toward a louder reading: fast, so onsets read. */
export const METER_ATTACK_MS = 35;
/** Time constant of the fall toward a quieter reading: slower, so speech does not flicker. */
export const METER_RELEASE_MS = 280;

/** What a meter accepts: one level (0..1) per reading, or a reset to silence. */
export interface VoiceMeterHandle {
  push: (level: number) => void;
  clear: () => void;
}

/** The three meters a recording can feed. */
export const VOICE_METER_CHANNELS = {
  microphone: 'microphone',
  system: 'system',
  /** The compact pill: the louder track per reading. */
  combined: 'combined'
} as const;

export type VoiceMeterChannel =
  (typeof VOICE_METER_CHANNELS)[keyof typeof VOICE_METER_CHANNELS];

/**
 * The meter reacts while audio is written: recording, with at least one track
 * (microphone, or system audio when it is recorded) unmuted. It shows the
 * loudest unmuted track (the Rust level already skips muted ones).
 */
export function isVoiceMeterLive(
  status: MeetingStatus,
  mutes: SourceMutes
): boolean {
  const isSystemAudible = mutes.isSystemRecorded && !mutes.isSystemMuted;
  return (
    status === MEETING_STATUSES.recording &&
    (!mutes.isMicrophoneMuted || isSystemAudible)
  );
}

/** Clamps to 0..1; non-finite input (NaN, infinities) reads as 0. */
export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Moves the shown level toward `target` over `elapsedMs`: an exponential
 * approach with a short time constant when rising (attack) and a longer one
 * when falling (release). Never overshoots the target.
 */
export function smoothLevel(
  current: number,
  target: number,
  elapsedMs: number
): number {
  const from = clampUnit(current);
  const to = clampUnit(target);
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return from;
  }
  const timeConstant = to > from ? METER_ATTACK_MS : METER_RELEASE_MS;
  const progress = 1 - Math.exp(-elapsedMs / timeConstant);
  return from + (to - from) * progress;
}

/** The compact meter's level: the louder of the two tracks. */
export function combinedLevel(
  reading: Pick<MeetingLevelDto, 'microphone' | 'system'>
): number {
  return Math.max(
    clampUnit(reading.microphone),
    clampUnit(reading.system ?? 0)
  );
}

/** Bar height in CSS pixels: a flat pill for silence, the full track at 1. */
export function meterBarHeight(level: number, trackHeight: number): number {
  return Math.max(METER_BAR_MIN_PX, clampUnit(level) * trackHeight);
}

/** Bars a meter of `width` CSS pixels keeps: every slot plus the one scrolling in. */
export function meterBarCapacity(width: number): number {
  const slot = METER_BAR_WIDTH_PX + METER_BAR_GAP_PX;
  const slots = Number.isFinite(width) && width > 0 ? width / slot : 0;
  return Math.ceil(slots) + 2;
}

/**
 * Appends `level` (clamped) to `history` in place, oldest first, keeping at
 * most `capacity` readings. In place because it runs on every animation frame
 * sample; callers own the array.
 */
export function pushMeterLevel(
  history: number[],
  level: number,
  capacity: number
): void {
  history.push(clampUnit(level));
  const excess = history.length - Math.max(1, capacity);
  if (excess > 0) {
    history.splice(0, excess);
  }
}
