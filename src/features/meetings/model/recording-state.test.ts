import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  PAUSE_ACTIONS,
  MUTE_ACTIONS,
  formatElapsedTime,
  meetingElapsedMilliseconds,
  recordingControlsFor,
  sourceMutesOf
} from './recording-state';
import type { SourceMutes } from './recording-state';

const UNMUTED: SourceMutes = {
  isMicrophoneMuted: false,
  isSystemMuted: false,
  isSystemRecorded: true
};

describe('recordingControlsFor', () => {
  it('draft: Record is enabled, pause/stop/both mutes are shown but disabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.draft, {
      ...UNMUTED,
      isSystemRecorded: false
    });
    expect(controls.record).toEqual({ isVisible: true, isEnabled: true });
    expect(controls.pause).toMatchObject({ isVisible: true, isEnabled: false });
    expect(controls.stop).toMatchObject({ isVisible: true, isEnabled: false });
    expect(controls.microphoneMute).toMatchObject({
      isVisible: true,
      isEnabled: false
    });
    expect(controls.systemMute).toMatchObject({
      isVisible: true,
      isEnabled: false
    });
  });

  it('recording: Record is gone, Pause/Stop/both mutes are enabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.recording, UNMUTED);
    expect(controls.record.isVisible).toBe(false);
    expect(controls.pause).toMatchObject({
      isEnabled: true,
      action: PAUSE_ACTIONS.pause
    });
    expect(controls.stop.isEnabled).toBe(true);
    expect(controls.microphoneMute).toMatchObject({
      isEnabled: true,
      action: MUTE_ACTIONS.mute
    });
    expect(controls.systemMute).toMatchObject({
      isEnabled: true,
      action: MUTE_ACTIONS.mute
    });
  });

  it('paused: the pause control becomes Resume, Stop and the mutes stay enabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.paused, {
      ...UNMUTED,
      isMicrophoneMuted: true
    });
    expect(controls.pause).toMatchObject({
      isEnabled: true,
      action: PAUSE_ACTIONS.resume
    });
    expect(controls.stop.isEnabled).toBe(true);
    expect(controls.microphoneMute).toMatchObject({
      isEnabled: true,
      action: MUTE_ACTIONS.unmute
    });
    expect(controls.systemMute.action).toBe(MUTE_ACTIONS.mute);
  });

  it('mutes each source independently', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.recording, {
      ...UNMUTED,
      isSystemMuted: true
    });
    expect(controls.microphoneMute.action).toBe(MUTE_ACTIONS.mute);
    expect(controls.systemMute.action).toBe(MUTE_ACTIONS.unmute);
  });

  it('hides the system mute while recording without system audio', () => {
    for (const status of [
      MEETING_STATUSES.recording,
      MEETING_STATUSES.paused
    ]) {
      const controls = recordingControlsFor(status, {
        ...UNMUTED,
        isSystemRecorded: false
      });
      expect(controls.systemMute.isVisible).toBe(false);
      expect(controls.microphoneMute.isEnabled).toBe(true);
    }
  });

  it('ended: every recording control is hidden, Record included', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.ended, UNMUTED);
    expect(controls.record.isVisible).toBe(false);
    expect(controls.pause.isVisible).toBe(false);
    expect(controls.stop.isVisible).toBe(false);
    expect(controls.microphoneMute.isVisible).toBe(false);
    expect(controls.systemMute.isVisible).toBe(false);
  });
});

describe('sourceMutesOf', () => {
  it('reads the flags and whether a system track exists', () => {
    expect(
      sourceMutesOf({
        isMicrophoneMuted: true,
        isSystemMuted: false,
        systemRecordingFile: null
      })
    ).toEqual({
      isMicrophoneMuted: true,
      isSystemMuted: false,
      isSystemRecorded: false
    });
  });
});

describe('meetingElapsedMilliseconds', () => {
  it('adds the running segment to the recorded time', () => {
    expect(
      meetingElapsedMilliseconds(
        { activeMs: 3_000, runningSince: 10_000 },
        12_000
      )
    ).toBe(5_000);
  });

  it('stops advancing while paused or ended (no running segment)', () => {
    const paused = { activeMs: 3_000, runningSince: null };
    expect(meetingElapsedMilliseconds(paused, 10_000)).toBe(3_000);
    expect(meetingElapsedMilliseconds(paused, 999_000)).toBe(3_000);
  });

  it('never returns a negative duration', () => {
    expect(
      meetingElapsedMilliseconds({ activeMs: 0, runningSince: 10_000 }, 5_000)
    ).toBe(0);
  });
});

describe('formatElapsedTime', () => {
  it('formats as mm:ss and drops the milliseconds', () => {
    expect(formatElapsedTime(0)).toBe('00:00');
    expect(formatElapsedTime(999)).toBe('00:00');
    expect(formatElapsedTime(9_000)).toBe('00:09');
    expect(formatElapsedTime(65_900)).toBe('01:05');
  });

  it('keeps counting minutes past one hour', () => {
    expect(formatElapsedTime(3_725_000)).toBe('62:05');
  });

  it('clamps negative input to zero', () => {
    expect(formatElapsedTime(-5_000)).toBe('00:00');
  });
});
