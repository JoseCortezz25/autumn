import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import type { MeetingDto } from '../api/meeting.contracts';
import {
  POPUP_CONTROL_KINDS,
  POPUP_KEY_ACTIONS,
  POPUP_MODES,
  POPUP_MODE_STORAGE_KEY,
  isSameMeeting,
  meetingIdFromSearch,
  parsePopupMode,
  popupControlsFor,
  popupKeyAction,
  readPopupMode,
  toggledPopupMode,
  writePopupMode
} from './meeting-popup';
import type { PopupKeyInput } from './meeting-popup';

function keyInput(overrides: Partial<PopupKeyInput>): PopupKeyInput {
  return {
    key: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    ...overrides
  };
}

describe('popupKeyAction', () => {
  it('maps Space to pause or resume', () => {
    expect(popupKeyAction(keyInput({ key: ' ' }))).toBe(
      POPUP_KEY_ACTIONS.togglePause
    );
  });

  it('maps M in either case to mute or unmute', () => {
    expect(popupKeyAction(keyInput({ key: 'm' }))).toBe(
      POPUP_KEY_ACTIONS.toggleMute
    );
    expect(popupKeyAction(keyInput({ key: 'M' }))).toBe(
      POPUP_KEY_ACTIONS.toggleMute
    );
  });

  it('maps S in either case to the system-audio mute', () => {
    expect(popupKeyAction(keyInput({ key: 's' }))).toBe(
      POPUP_KEY_ACTIONS.toggleSystemMute
    );
    expect(popupKeyAction(keyInput({ key: 'S' }))).toBe(
      POPUP_KEY_ACTIONS.toggleSystemMute
    );
  });

  it('maps Escape to hide, never to stop', () => {
    expect(popupKeyAction(keyInput({ key: 'Escape' }))).toBe(
      POPUP_KEY_ACTIONS.hide
    );
  });

  it('ignores other keys', () => {
    expect(popupKeyAction(keyInput({ key: 'Enter' }))).toBeNull();
    expect(popupKeyAction(keyInput({ key: 'x' }))).toBeNull();
  });

  it('ignores shortcuts with a modifier key held', () => {
    expect(popupKeyAction(keyInput({ key: 'm', metaKey: true }))).toBeNull();
    expect(popupKeyAction(keyInput({ key: ' ', ctrlKey: true }))).toBeNull();
    expect(popupKeyAction(keyInput({ key: 'm', altKey: true }))).toBeNull();
  });

  it('ignores auto-repeated keys so holding Space does not flicker', () => {
    expect(popupKeyAction(keyInput({ key: ' ', repeat: true }))).toBeNull();
  });
});

describe('meetingIdFromSearch', () => {
  it('reads the meeting id from the popup route', () => {
    expect(meetingIdFromSearch('?window=meeting-popup&meeting=abc-123')).toBe(
      'abc-123'
    );
  });

  it('returns null when the id is missing or blank', () => {
    expect(meetingIdFromSearch('?window=meeting-popup')).toBeNull();
    expect(meetingIdFromSearch('?meeting=%20%20')).toBeNull();
  });
});

const MUTES = {
  isMicrophoneMuted: false,
  isSystemMuted: false,
  isSystemRecorded: true
};

describe('popupControlsFor', () => {
  it('renders only the enabled controls of each state', () => {
    expect(popupControlsFor(MEETING_STATUSES.draft, MUTES)).toEqual([
      POPUP_CONTROL_KINDS.record
    ]);
    expect(popupControlsFor(MEETING_STATUSES.recording, MUTES)).toEqual([
      POPUP_CONTROL_KINDS.pause,
      POPUP_CONTROL_KINDS.stop,
      POPUP_CONTROL_KINDS.mute,
      POPUP_CONTROL_KINDS.systemMute
    ]);
    expect(
      popupControlsFor(MEETING_STATUSES.paused, {
        ...MUTES,
        isMicrophoneMuted: true
      })
    ).toEqual([
      POPUP_CONTROL_KINDS.resume,
      POPUP_CONTROL_KINDS.stop,
      POPUP_CONTROL_KINDS.unmute,
      POPUP_CONTROL_KINDS.systemMute
    ]);
    expect(popupControlsFor(MEETING_STATUSES.ended, MUTES)).toEqual([]);
  });

  it('shows Unmute only for the muted source', () => {
    const systemMuted = popupControlsFor(MEETING_STATUSES.recording, {
      ...MUTES,
      isSystemMuted: true
    });
    expect(systemMuted).toContain(POPUP_CONTROL_KINDS.systemUnmute);
    expect(systemMuted).toContain(POPUP_CONTROL_KINDS.mute);
    expect(systemMuted).not.toContain(POPUP_CONTROL_KINDS.unmute);
  });

  it('leaves out the system mute while system audio is not recorded', () => {
    const controls = popupControlsFor(MEETING_STATUSES.recording, {
      ...MUTES,
      isSystemRecorded: false
    });
    expect(controls).not.toContain(POPUP_CONTROL_KINDS.systemMute);
    expect(controls).not.toContain(POPUP_CONTROL_KINDS.systemUnmute);
    expect(controls).toContain(POPUP_CONTROL_KINDS.mute);
  });
});

describe('popup modes', () => {
  it('parses a stored mode; anything unknown is the expanded card', () => {
    expect(parsePopupMode('compact')).toBe(POPUP_MODES.compact);
    expect(parsePopupMode('expanded')).toBe(POPUP_MODES.expanded);
    expect(parsePopupMode(null)).toBe(POPUP_MODES.expanded);
    expect(parsePopupMode('huge')).toBe(POPUP_MODES.expanded);
  });

  it('toggles between the two layouts', () => {
    expect(toggledPopupMode(POPUP_MODES.compact)).toBe(POPUP_MODES.expanded);
    expect(toggledPopupMode(POPUP_MODES.expanded)).toBe(POPUP_MODES.compact);
  });

  it('remembers the mode in storage', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value)
    };
    expect(readPopupMode(storage)).toBe(POPUP_MODES.expanded);
    writePopupMode(storage, POPUP_MODES.compact);
    expect(values.get(POPUP_MODE_STORAGE_KEY)).toBe('compact');
    expect(readPopupMode(storage)).toBe(POPUP_MODES.compact);
  });

  it('falls back to expanded when storage is missing or throws', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      }
    };
    expect(readPopupMode(null)).toBe(POPUP_MODES.expanded);
    expect(readPopupMode(broken)).toBe(POPUP_MODES.expanded);
    expect(() => writePopupMode(broken, POPUP_MODES.compact)).not.toThrow();
    expect(() => writePopupMode(null, POPUP_MODES.compact)).not.toThrow();
  });
});

describe('isSameMeeting', () => {
  const meeting: MeetingDto = {
    id: 'm1',
    title: 'Standup',
    status: MEETING_STATUSES.recording,
    kind: 'virtual',
    startedAt: 1,
    endedAt: null,
    noteId: 'n1',
    notes: '',
    notesVersion: 1,
    recordingFile: 'm1.wav',
    systemRecordingFile: 'm1-system.wav',
    activeMs: 0,
    runningSince: 1,
    isMicrophoneMuted: false,
    isSystemMuted: false,
    createdAt: 1,
    updatedAt: 1,
    version: 3
  };

  it('treats an identical re-read as the same meeting', () => {
    expect(isSameMeeting(meeting, { ...meeting })).toBe(true);
  });

  it('notices any changed field', () => {
    expect(isSameMeeting(meeting, { ...meeting, isSystemMuted: true })).toBe(
      false
    );
    expect(
      isSameMeeting(meeting, {
        ...meeting,
        status: MEETING_STATUSES.paused,
        runningSince: null
      })
    ).toBe(false);
    expect(isSameMeeting(meeting, { ...meeting, version: 4 })).toBe(false);
  });

  it('compares against no meeting yet', () => {
    expect(isSameMeeting(null, meeting)).toBe(false);
  });
});
