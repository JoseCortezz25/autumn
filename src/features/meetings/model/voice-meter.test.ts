import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  VOICE_METER_BAR_COUNT,
  clampUnit,
  isVoiceMeterLive,
  voiceMeterBars
} from './voice-meter';

describe('isVoiceMeterLive', () => {
  it('is live only while recording and not muted', () => {
    expect(isVoiceMeterLive(MEETING_STATUSES.recording, false)).toBe(true);
    expect(isVoiceMeterLive(MEETING_STATUSES.recording, true)).toBe(false);
    expect(isVoiceMeterLive(MEETING_STATUSES.paused, false)).toBe(false);
    expect(isVoiceMeterLive(MEETING_STATUSES.draft, false)).toBe(false);
    expect(isVoiceMeterLive(MEETING_STATUSES.ended, false)).toBe(false);
  });
});

describe('clampUnit', () => {
  it('clamps to 0..1 and reads non-finite values as 0', () => {
    expect(clampUnit(-0.5)).toBe(0);
    expect(clampUnit(1.7)).toBe(1);
    expect(clampUnit(0.25)).toBe(0.25);
    expect(clampUnit(Number.NaN)).toBe(0);
    expect(clampUnit(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('voiceMeterBars', () => {
  it('rests flat at level 0 with one bar per meter segment', () => {
    const bars = voiceMeterBars(0);
    expect(bars).toHaveLength(VOICE_METER_BAR_COUNT);
    expect(bars.every(bar => bar === 0)).toBe(true);
  });

  it('fills the peak bar at full level and keeps every bar in 0..1', () => {
    const bars = voiceMeterBars(1);
    expect(Math.max(...bars)).toBe(1);
    expect(bars.every(bar => bar >= 0 && bar <= 1)).toBe(true);
  });

  it('grows monotonically with the level', () => {
    const quiet = voiceMeterBars(0.1);
    const loud = voiceMeterBars(0.5);
    quiet.forEach((bar, index) =>
      expect(loud[index]).toBeGreaterThanOrEqual(bar)
    );
  });

  it('clamps out-of-range levels', () => {
    expect(voiceMeterBars(3)).toEqual(voiceMeterBars(1));
    expect(voiceMeterBars(-1)).toEqual(voiceMeterBars(0));
  });
});
