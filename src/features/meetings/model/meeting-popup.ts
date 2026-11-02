import type { MeetingStatus } from '../api/meeting.contracts';
import {
  MUTE_ACTIONS,
  PAUSE_ACTIONS,
  recordingControlsFor
} from './recording-state';
import type { ControlState } from './recording-state';

/**
 * Pure rules of the floating meeting controls.
 *
 * Keyboard contract (active only while the popup has focus, ignored while a
 * modifier key is held or a key auto-repeats):
 * - Space: pause or resume (the same toggle as the Pause button).
 * - M: mute or unmute the microphone.
 * - Escape: hide the popup. The recording keeps running; only Stop ends it.
 */
export const POPUP_KEY_ACTIONS = {
  togglePause: 'togglePause',
  toggleMute: 'toggleMute',
  hide: 'hide'
} as const;

export type PopupKeyAction =
  (typeof POPUP_KEY_ACTIONS)[keyof typeof POPUP_KEY_ACTIONS];

export interface PopupKeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
}

export function popupKeyAction(input: PopupKeyInput): PopupKeyAction | null {
  if (input.ctrlKey || input.metaKey || input.altKey || input.repeat) {
    return null;
  }
  if (input.key === ' ') {
    return POPUP_KEY_ACTIONS.togglePause;
  }
  if (input.key === 'm' || input.key === 'M') {
    return POPUP_KEY_ACTIONS.toggleMute;
  }
  if (input.key === 'Escape') {
    return POPUP_KEY_ACTIONS.hide;
  }
  return null;
}

/** Meeting id from the popup route query (`?window=meeting-popup&meeting=<id>`). */
export function meetingIdFromSearch(search: string): string | null {
  const meetingId = new URLSearchParams(search).get('meeting');
  return meetingId && meetingId.trim() !== '' ? meetingId : null;
}

export const POPUP_CONTROL_KINDS = {
  record: 'record',
  pause: 'pause',
  resume: 'resume',
  stop: 'stop',
  mute: 'mute',
  unmute: 'unmute'
} as const;

export type PopupControlKind =
  (typeof POPUP_CONTROL_KINDS)[keyof typeof POPUP_CONTROL_KINDS];

/**
 * The buttons the popup renders for a meeting state, in display order. Derived
 * from `recordingControlsFor` so the rule lives in one place: only controls that
 * are shown AND enabled appear (a disabled control is not rendered either).
 * - draft: Record only.
 * - recording: Pause, Stop, Mute.
 * - paused: Resume, Stop, Unmute (muted) or Mute (unmuted).
 * - ended: none.
 */
export function popupControlsFor(
  status: MeetingStatus,
  isMuted: boolean
): PopupControlKind[] {
  const controls = recordingControlsFor(status, isMuted);
  const kinds: PopupControlKind[] = [];
  if (isRendered(controls.record)) {
    kinds.push(POPUP_CONTROL_KINDS.record);
  }
  if (isRendered(controls.pause)) {
    kinds.push(
      controls.pause.action === PAUSE_ACTIONS.resume
        ? POPUP_CONTROL_KINDS.resume
        : POPUP_CONTROL_KINDS.pause
    );
  }
  if (isRendered(controls.stop)) {
    kinds.push(POPUP_CONTROL_KINDS.stop);
  }
  if (isRendered(controls.mute)) {
    kinds.push(
      controls.mute.action === MUTE_ACTIONS.unmute
        ? POPUP_CONTROL_KINDS.unmute
        : POPUP_CONTROL_KINDS.mute
    );
  }
  return kinds;
}

function isRendered(control: ControlState): boolean {
  return control.isVisible && control.isEnabled;
}
