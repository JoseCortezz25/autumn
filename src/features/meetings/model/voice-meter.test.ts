import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  METER_BAR_GAP_PX,
  METER_BAR_MIN_PX,
  METER_BAR_WIDTH_PX,
  clampUnit,
  combinedLevel,
  isVoiceMeterLive,
  meterBarCapacity,
  meterBarHeight,
  pushMeterLevel,
  smoothLevel
} from './voice-meter';

describe('isVoiceMeterLive', () => {
  const open = {
    isMicrophoneMuted: false,
    isSystemMuted: false,
    isSystemRecorded: true
  };

  it('is live only while recording', () => {
    expect(isVoiceMeterLive(MEETING_STATUSES.recording, open)).toBe(true);
    expect(isVoiceMeterLive(MEETING_STATUSES.paused, open)).toBe(false);
    expect(isVoiceMeterLive(MEETING_STATUSES.draft, open)).toBe(false);
    expect(isVoiceMeterLive(MEETING_STATUSES.ended, open)).toBe(false);
  });

  it('stays live while any recorded source is unmuted', () => {
    const recording = MEETING_STATUSES.recording;
    expect(
      isVoiceMeterLive(recording, { ...open, isMicrophoneMuted: true })
    ).toBe(true);
    expect(isVoiceMeterLive(recording, { ...open, isSystemMuted: true })).toBe(
      true
    );
    expect(
      isVoiceMeterLive(recording, {
        ...open,
        isMicrophoneMuted: true,
        isSystemMuted: true
      })
    ).toBe(false);
    // Without a system track, the microphone mute alone silences the meter.
    expect(
      isVoiceMeterLive(recording, {
        ...open,
        isMicrophoneMuted: true,
        isSystemRecorded: false
      })
    ).toBe(false);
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

describe('smoothLevel', () => {
  it('rises fast toward a louder reading (attack)', () => {
    expect(smoothLevel(0, 1, 50)).toBeGreaterThan(0.75);
    expect(smoothLevel(0, 1, 16)).toBeGreaterThan(0.3);
  });

  it('falls slowly toward a quieter reading (release)', () => {
    expect(smoothLevel(1, 0, 50)).toBeGreaterThan(0.8);
    expect(smoothLevel(1, 0, 600)).toBeLessThan(0.15);
  });

  it('releases slower than it attacks over the same time', () => {
    const rise = smoothLevel(0, 1, 40);
    const fall = 1 - smoothLevel(1, 0, 40);
    expect(rise).toBeGreaterThan(fall);
  });

  it('never overshoots and settles on the target', () => {
    expect(smoothLevel(0.2, 0.6, 10_000)).toBeCloseTo(0.6, 5);
    expect(smoothLevel(0.6, 0.2, 10_000)).toBeCloseTo(0.2, 5);
    for (const elapsed of [1, 16, 100, 1000]) {
      const up = smoothLevel(0.2, 0.6, elapsed);
      expect(up).toBeGreaterThanOrEqual(0.2);
      expect(up).toBeLessThanOrEqual(0.6);
    }
  });

  it('keeps the current level when no time passed or time is not finite', () => {
    expect(smoothLevel(0.4, 1, 0)).toBe(0.4);
    expect(smoothLevel(0.4, 1, -5)).toBe(0.4);
    expect(smoothLevel(0.4, 1, Number.NaN)).toBe(0.4);
  });

  it('clamps out-of-range levels', () => {
    expect(smoothLevel(-1, 3, 10_000)).toBeCloseTo(1, 5);
    expect(smoothLevel(Number.NaN, 0, 10)).toBe(0);
  });
});

describe('combinedLevel', () => {
  it('keeps the louder track', () => {
    expect(combinedLevel({ microphone: 0.2, system: 0.7 })).toBe(0.7);
    expect(combinedLevel({ microphone: 0.9, system: 0.1 })).toBe(0.9);
  });

  it('reads a missing system track as silence and clamps', () => {
    expect(combinedLevel({ microphone: 0.3, system: null })).toBe(0.3);
    expect(combinedLevel({ microphone: 4, system: null })).toBe(1);
  });
});

describe('meterBarHeight', () => {
  it('draws silence as a flat minimum bar', () => {
    expect(meterBarHeight(0, 22)).toBe(METER_BAR_MIN_PX);
    expect(meterBarHeight(Number.NaN, 22)).toBe(METER_BAR_MIN_PX);
  });

  it('fills the track at full level and grows monotonically', () => {
    expect(meterBarHeight(1, 22)).toBe(22);
    expect(meterBarHeight(5, 22)).toBe(22);
    const quiet = meterBarHeight(0.25, 22);
    const loud = meterBarHeight(0.6, 22);
    expect(quiet).toBeGreaterThan(METER_BAR_MIN_PX);
    expect(loud).toBeGreaterThan(quiet);
  });
});

describe('meterBarCapacity', () => {
  it('fits one bar per slot plus the bar scrolling in', () => {
    const slot = METER_BAR_WIDTH_PX + METER_BAR_GAP_PX;
    expect(meterBarCapacity(slot * 10)).toBe(12);
    expect(meterBarCapacity(slot * 10 + 1)).toBe(13);
  });

  it('keeps at least the live bar for an empty or invalid width', () => {
    expect(meterBarCapacity(0)).toBe(2);
    expect(meterBarCapacity(Number.NaN)).toBe(2);
  });
});

describe('pushMeterLevel', () => {
  it('appends the newest level on the right and drops the oldest', () => {
    const history = [0.1, 0.2, 0.3];
    pushMeterLevel(history, 0.4, 3);
    expect(history).toEqual([0.2, 0.3, 0.4]);
  });

  it('grows up to the capacity, then trims a history that is too long', () => {
    const history = [0.1];
    pushMeterLevel(history, 2, 3);
    expect(history).toEqual([0.1, 1]);
    const long = [0.1, 0.2, 0.3, 0.4];
    pushMeterLevel(long, 0.5, 2);
    expect(long).toEqual([0.4, 0.5]);
  });
});
