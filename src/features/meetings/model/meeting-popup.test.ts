import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  POPUP_CONTROL_KINDS,
  POPUP_KEY_ACTIONS,
  meetingIdFromSearch,
  popupControlsFor,
  popupKeyAction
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

  it('maps Escape to hide, never to stop', () => {
    expect(popupKeyAction(keyInput({ key: 'Escape' }))).toBe(
      POPUP_KEY_ACTIONS.hide
    );
  });

  it('ignores other keys', () => {
    expect(popupKeyAction(keyInput({ key: 'Enter' }))).toBeNull();
    expect(popupKeyAction(keyInput({ key: 's' }))).toBeNull();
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

describe('popupControlsFor', () => {
  it('renders only the enabled controls of each state', () => {
    expect(popupControlsFor(MEETING_STATUSES.draft, false)).toEqual([
      POPUP_CONTROL_KINDS.record
    ]);
    expect(popupControlsFor(MEETING_STATUSES.recording, false)).toEqual([
      POPUP_CONTROL_KINDS.pause,
      POPUP_CONTROL_KINDS.stop,
      POPUP_CONTROL_KINDS.mute
    ]);
    expect(popupControlsFor(MEETING_STATUSES.paused, true)).toEqual([
      POPUP_CONTROL_KINDS.resume,
      POPUP_CONTROL_KINDS.stop,
      POPUP_CONTROL_KINDS.unmute
    ]);
    expect(popupControlsFor(MEETING_STATUSES.ended, false)).toEqual([]);
  });

  it('shows Unmute only while muted', () => {
    expect(popupControlsFor(MEETING_STATUSES.recording, true)).toContain(
      POPUP_CONTROL_KINDS.unmute
    );
    expect(popupControlsFor(MEETING_STATUSES.recording, false)).not.toContain(
      POPUP_CONTROL_KINDS.unmute
    );
  });
});
