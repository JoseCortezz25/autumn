import { MEETING_STATUSES } from '../api/meeting.contracts';
import type { MeetingStatus } from '../api/meeting.contracts';

export const PAUSE_ACTIONS = {
  pause: 'pause',
  resume: 'resume'
} as const;

export type PauseAction = (typeof PAUSE_ACTIONS)[keyof typeof PAUSE_ACTIONS];

export const MUTE_ACTIONS = {
  mute: 'mute',
  unmute: 'unmute'
} as const;

export type MuteAction = (typeof MUTE_ACTIONS)[keyof typeof MUTE_ACTIONS];

export interface ControlState {
  /** Hidden controls are not rendered at all. */
  isVisible: boolean;
  isEnabled: boolean;
}

export interface RecordingControls {
  record: ControlState;
  pause: ControlState & { action: PauseAction };
  stop: ControlState;
  mute: ControlState & { action: MuteAction };
}

const HIDDEN: ControlState = { isVisible: false, isEnabled: false };
const DISABLED: ControlState = { isVisible: true, isEnabled: false };
const ENABLED: ControlState = { isVisible: true, isEnabled: true };

/**
 * Controls per state (the Rust state machine enforces the same rules):
 * - draft: Record enabled; pause, stop and mute shown disabled.
 * - recording: Pause enabled; Stop and Mute enabled; Record hidden.
 * - paused: Resume enabled (same button as Pause); Stop and Mute enabled.
 * - ended: nothing; the Record control is gone for good.
 */
export function recordingControlsFor(
  status: MeetingStatus,
  isMuted: boolean
): RecordingControls {
  const mute = {
    action: isMuted ? MUTE_ACTIONS.unmute : MUTE_ACTIONS.mute
  } as const;
  switch (status) {
    case MEETING_STATUSES.draft:
      return {
        record: ENABLED,
        pause: { ...DISABLED, action: PAUSE_ACTIONS.pause },
        stop: DISABLED,
        mute: { ...DISABLED, ...mute }
      };
    case MEETING_STATUSES.recording:
      return {
        record: HIDDEN,
        pause: { ...ENABLED, action: PAUSE_ACTIONS.pause },
        stop: ENABLED,
        mute: { ...ENABLED, ...mute }
      };
    case MEETING_STATUSES.paused:
      return {
        record: HIDDEN,
        pause: { ...ENABLED, action: PAUSE_ACTIONS.resume },
        stop: ENABLED,
        mute: { ...ENABLED, ...mute }
      };
    case MEETING_STATUSES.ended:
      return {
        record: HIDDEN,
        pause: { ...HIDDEN, action: PAUSE_ACTIONS.pause },
        stop: HIDDEN,
        mute: { ...HIDDEN, ...mute }
      };
  }
}

/**
 * Milliseconds recorded so far. Paused and ended time does not count: only the
 * running segment (`runningSince` set) adds `now - runningSince`. Never negative.
 */
export function meetingElapsedMilliseconds(
  meeting: { activeMs: number; runningSince: number | null },
  now: number
): number {
  const running =
    meeting.runningSince === null ? 0 : Math.max(0, now - meeting.runningSince);
  return Math.max(0, meeting.activeMs) + running;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** `mm:ss` for an elapsed duration; minutes keep counting past 59. */
export function formatElapsedTime(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / MS_PER_SECOND);
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}
