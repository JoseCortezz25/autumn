import { describe, expect, it } from 'vitest';
import { MEETING_STATUSES } from '../api/meeting.contracts';
import {
  EMPTY_TRACK_LEVELS,
  VOICE_METER_BAR_COUNT,
  clampUnit,
  combinedLevels,
  isVoiceMeterLive,
  pushTrackLevels,
  pushVoiceLevel,
  voiceMeterBars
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

describe('pushVoiceLevel', () => {
  it('appends the newest reading on the right', () => {
    expect(pushVoiceLevel([0.1], 0.4)).toEqual([0.1, 0.4]);
  });

  it('keeps only the readings the meter shows', () => {
    let history: number[] = [];
    for (let index = 0; index < VOICE_METER_BAR_COUNT + 5; index += 1) {
      history = pushVoiceLevel(history, index / 100);
    }
    expect(history).toHaveLength(VOICE_METER_BAR_COUNT);
    expect(history[history.length - 1]).toBe((VOICE_METER_BAR_COUNT + 4) / 100);
  });

  it('clamps readings and never mutates the history', () => {
    const history = [0.2];
    expect(pushVoiceLevel(history, 3)).toEqual([0.2, 1]);
    expect(pushVoiceLevel(history, Number.NaN)).toEqual([0.2, 0]);
    expect(history).toEqual([0.2]);
  });
});

describe('voiceMeterBars', () => {
  it('rests flat with an empty history, one bar per meter segment', () => {
    const bars = voiceMeterBars([]);
    expect(bars).toHaveLength(VOICE_METER_BAR_COUNT);
    expect(bars.every(bar => bar === 0)).toBe(true);
  });

  it('pads a short history with flat bars on the left', () => {
    const bars = voiceMeterBars([1]);
    expect(bars[bars.length - 1]).toBe(1);
    expect(bars.slice(0, -1).every(bar => bar === 0)).toBe(true);
  });

  it('shows the newest readings when the history is longer', () => {
    const history = [
      ...Array.from({ length: VOICE_METER_BAR_COUNT }, () => 0),
      1
    ];
    const bars = voiceMeterBars(history);
    expect(bars).toHaveLength(VOICE_METER_BAR_COUNT);
    expect(bars[bars.length - 1]).toBe(1);
  });

  it('lifts quiet readings and grows monotonically', () => {
    const [quiet] = voiceMeterBars([0.04]).slice(-1);
    const [loud] = voiceMeterBars([0.3]).slice(-1);
    expect(quiet).toBeGreaterThan(0.04);
    expect(loud).toBeGreaterThan(quiet ?? 0);
  });

  it('keeps every bar in 0..1', () => {
    const bars = voiceMeterBars([0, 0.5, 1, 3, -1]);
    expect(bars.every(bar => bar >= 0 && bar <= 1)).toBe(true);
  });
});

describe('pushTrackLevels', () => {
  it('appends each track reading to its own history', () => {
    const once = pushTrackLevels(EMPTY_TRACK_LEVELS, {
      microphone: 0.4,
      system: 0.7
    });
    expect(once).toEqual({ microphone: [0.4], system: [0.7] });
    const twice = pushTrackLevels(once, { microphone: 2, system: 0.1 });
    expect(twice).toEqual({ microphone: [0.4, 1], system: [0.7, 0.1] });
  });

  it('reads a missing system track as silence so both stay aligned', () => {
    expect(
      pushTrackLevels(EMPTY_TRACK_LEVELS, { microphone: 0.3, system: null })
    ).toEqual({ microphone: [0.3], system: [0] });
  });

  it('never mutates the previous history', () => {
    const history = { microphone: [0.1], system: [0.2] };
    pushTrackLevels(history, { microphone: 0.5, system: 0.5 });
    expect(history).toEqual({ microphone: [0.1], system: [0.2] });
  });
});

describe('combinedLevels', () => {
  it('keeps the louder track per reading', () => {
    expect(
      combinedLevels({ microphone: [0.1, 0.8, 0], system: [0.5, 0.2, 0] })
    ).toEqual([0.5, 0.8, 0]);
  });

  it('aligns histories of different lengths on the newest reading', () => {
    expect(combinedLevels({ microphone: [0.2, 0.3], system: [0.9] })).toEqual([
      0.2, 0.9
    ]);
    expect(combinedLevels(EMPTY_TRACK_LEVELS)).toEqual([]);
  });
});
