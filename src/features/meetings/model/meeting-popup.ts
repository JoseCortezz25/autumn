import type { MeetingDto, MeetingStatus } from '../api/meeting.contracts';
import {
  MUTE_ACTIONS,
  PAUSE_ACTIONS,
  recordingControlsFor
} from './recording-state';
import type { ControlState, SourceMutes } from './recording-state';

/**
 * Pure rules of the floating meeting controls.
 *
 * Keyboard contract (active only while the popup has focus, ignored while a
 * modifier key is held or a key auto-repeats):
 * - Space: pause or resume (the same toggle as the Pause button).
 * - M: mute or unmute the microphone ("You").
 * - S: mute or unmute system audio ("Others"), when it is being recorded.
 * - Escape: hide the popup. The recording keeps running; only Stop ends it.
 */
export const POPUP_KEY_ACTIONS = {
  togglePause: 'togglePause',
  toggleMute: 'toggleMute',
  toggleSystemMute: 'toggleSystemMute',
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
  if (input.key === 's' || input.key === 'S') {
    return POPUP_KEY_ACTIONS.toggleSystemMute;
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
  unmute: 'unmute',
  systemMute: 'systemMute',
  systemUnmute: 'systemUnmute'
} as const;

export type PopupControlKind =
  (typeof POPUP_CONTROL_KINDS)[keyof typeof POPUP_CONTROL_KINDS];

/**
 * The buttons the popup renders for a meeting state, in display order. Derived
 * from `recordingControlsFor` so the rule lives in one place: only controls that
 * are shown AND enabled appear (a disabled control is not rendered either).
 * - draft: Record only.
 * - recording: Pause, Stop, microphone Mute, system Mute.
 * - paused: Resume, Stop, and each mute as Unmute (muted) or Mute (unmuted).
 * - ended: none.
 * The system mute is left out while system audio is not being recorded.
 */
export function popupControlsFor(
  status: MeetingStatus,
  mutes: SourceMutes
): PopupControlKind[] {
  const controls = recordingControlsFor(status, mutes);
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
  if (isRendered(controls.microphoneMute)) {
    kinds.push(
      controls.microphoneMute.action === MUTE_ACTIONS.unmute
        ? POPUP_CONTROL_KINDS.unmute
        : POPUP_CONTROL_KINDS.mute
    );
  }
  if (isRendered(controls.systemMute)) {
    kinds.push(
      controls.systemMute.action === MUTE_ACTIONS.unmute
        ? POPUP_CONTROL_KINDS.systemUnmute
        : POPUP_CONTROL_KINDS.systemMute
    );
  }
  return kinds;
}

function isRendered(control: ControlState): boolean {
  return control.isVisible && control.isEnabled;
}

/** The two layouts of the floating controls (sizes live in Rust). */
export const POPUP_MODES = {
  compact: 'compact',
  expanded: 'expanded'
} as const;

export type PopupMode = (typeof POPUP_MODES)[keyof typeof POPUP_MODES];

/** Remembered per device, so the popup reopens in the layout the user left it in. */
export const POPUP_MODE_STORAGE_KEY = 'notacion.meeting-popup.mode';

/** A stored value back to a mode; anything unknown is the expanded card. */
export function parsePopupMode(raw: string | null): PopupMode {
  return raw === POPUP_MODES.compact
    ? POPUP_MODES.compact
    : POPUP_MODES.expanded;
}

export function toggledPopupMode(mode: PopupMode): PopupMode {
  return mode === POPUP_MODES.compact
    ? POPUP_MODES.expanded
    : POPUP_MODES.compact;
}

/** The storage calls the popup mode needs (`window.localStorage` in the app). */
export type PopupModeStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads the remembered mode; unavailable storage (private mode) means expanded. */
export function readPopupMode(storage: PopupModeStorage | null): PopupMode {
  try {
    return parsePopupMode(storage?.getItem(POPUP_MODE_STORAGE_KEY) ?? null);
  } catch {
    return POPUP_MODES.expanded;
  }
}

/** Remembers the mode; a storage failure only loses the preference. */
export function writePopupMode(
  storage: PopupModeStorage | null,
  mode: PopupMode
): void {
  try {
    storage?.setItem(POPUP_MODE_STORAGE_KEY, mode);
  } catch {
    // The popup still switches; it just reopens expanded next time.
  }
}

/**
 * True when a re-read meeting matches the one shown. Every field is a
 * primitive, so a shallow comparison is exact; keeping the shown object when
 * nothing changed saves the popup a render.
 */
export function isSameMeeting(
  shown: MeetingDto | null,
  next: MeetingDto
): boolean {
  if (shown === null) {
    return false;
  }
  const keys = Object.keys(next) as Array<keyof MeetingDto>;
  return (
    keys.length === Object.keys(shown).length &&
    keys.every(key => shown[key] === next[key])
  );
}

/** Exit animation of a layout before the window is resized (see `meeting-popup.css`). */
export const POPUP_LAYOUT_EXIT_MS = 120;
