import { AUDIO_SOURCES, MEETING_STATUSES } from '../api/meeting.contracts';
import type {
  AudioSource,
  MeetingLevelDto,
  MeetingStatus
} from '../api/meeting.contracts';
import type { SourceMutes } from './recording-state';

/**
 * Bars of the voice meter. The meter is a short scrolling history: one bar per
 * level reading (about 9 a second, so about 4 s of history), newest on the right, so speech reads as a
 * moving waveform rather than a static row.
 */
export const VOICE_METER_BAR_COUNT = 36;

/** Lifts quiet speech: a typical voice sits well below full scale. */
const VOICE_METER_GAIN = 1.25;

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
 * Appends a level reading (0..1) to the history, keeping the newest
 * `VOICE_METER_BAR_COUNT` readings (oldest first).
 */
export function pushVoiceLevel(
  history: readonly number[],
  level: number
): number[] {
  const next = [...history, clampUnit(level)];
  return next.slice(Math.max(0, next.length - VOICE_METER_BAR_COUNT));
}

/**
 * Bar heights (0..1), oldest left, for a level history. The square root and a
 * small gain make quiet speech visible; missing readings (a history shorter
 * than the meter) are flat bars on the left. An empty history rests flat.
 */
export function voiceMeterBars(history: readonly number[]): number[] {
  const recent = history.slice(
    Math.max(0, history.length - VOICE_METER_BAR_COUNT)
  );
  const padding = VOICE_METER_BAR_COUNT - recent.length;
  return Array.from({ length: VOICE_METER_BAR_COUNT }, (_, index) =>
    index < padding
      ? 0
      : clampUnit(
          Math.sqrt(clampUnit(recent[index - padding] ?? 0)) * VOICE_METER_GAIN
        )
  );
}

/** Recent level readings per track (oldest first), one history per source. */
export type TrackLevelHistory = Readonly<
  Record<AudioSource, readonly number[]>
>;

export const EMPTY_TRACK_LEVELS: TrackLevelHistory = {
  [AUDIO_SOURCES.microphone]: [],
  [AUDIO_SOURCES.system]: []
};

/**
 * Appends one per-track reading to each history. A track the recording does
 * not have (`system: null`) reads as silence, so both histories stay aligned.
 */
export function pushTrackLevels(
  history: TrackLevelHistory,
  reading: Pick<MeetingLevelDto, 'microphone' | 'system'>
): TrackLevelHistory {
  return {
    [AUDIO_SOURCES.microphone]: pushVoiceLevel(
      history.microphone,
      reading.microphone
    ),
    [AUDIO_SOURCES.system]: pushVoiceLevel(history.system, reading.system ?? 0)
  };
}

/**
 * One combined history for the compact meter: per reading, the louder of the
 * two tracks (muted and paused tracks already read as 0).
 */
export function combinedLevels(history: TrackLevelHistory): number[] {
  const microphone = history.microphone;
  const system = history.system;
  const length = Math.max(microphone.length, system.length);
  // Align on the newest reading: both histories end at the same tick.
  return Array.from({ length }, (_, index) =>
    Math.max(
      microphone[microphone.length - length + index] ?? 0,
      system[system.length - length + index] ?? 0
    )
  );
}
