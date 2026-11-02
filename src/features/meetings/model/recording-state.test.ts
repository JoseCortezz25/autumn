import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  PAUSE_ACTIONS,
  MUTE_ACTIONS,
  formatElapsedTime,
  meetingElapsedMilliseconds,
  recordingControlsFor
} from './recording-state';

describe('recordingControlsFor', () => {
  it('draft: Record is enabled, pause/stop/mute are shown but disabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.draft, false);
    expect(controls.record).toEqual({ isVisible: true, isEnabled: true });
    expect(controls.pause).toMatchObject({ isVisible: true, isEnabled: false });
    expect(controls.stop).toMatchObject({ isVisible: true, isEnabled: false });
    expect(controls.mute).toMatchObject({ isVisible: true, isEnabled: false });
  });

  it('recording: Record is gone, Pause/Stop/Mute are enabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.recording, false);
    expect(controls.record.isVisible).toBe(false);
    expect(controls.pause).toMatchObject({
      isEnabled: true,
      action: PAUSE_ACTIONS.pause
    });
    expect(controls.stop.isEnabled).toBe(true);
    expect(controls.mute).toMatchObject({
      isEnabled: true,
      action: MUTE_ACTIONS.mute
    });
  });

  it('paused: the pause control becomes Resume, Stop and Mute stay enabled', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.paused, true);
    expect(controls.pause).toMatchObject({
      isEnabled: true,
      action: PAUSE_ACTIONS.resume
    });
    expect(controls.stop.isEnabled).toBe(true);
    expect(controls.mute).toMatchObject({
      isEnabled: true,
      action: MUTE_ACTIONS.unmute
    });
  });

  it('ended: every recording control is hidden, Record included', () => {
    const controls = recordingControlsFor(MEETING_STATUSES.ended, false);
    expect(controls.record.isVisible).toBe(false);
    expect(controls.pause.isVisible).toBe(false);
    expect(controls.stop.isVisible).toBe(false);
    expect(controls.mute.isVisible).toBe(false);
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
