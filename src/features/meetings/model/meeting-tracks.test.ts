import { describe, expect, it } from 'vitest';
import {
  AUDIO_SOURCES,
  MEETING_KINDS,
  MEETING_STATUSES
} from '../api/meeting.contracts';
import {
  TRACK_STATES,
  popupTrackCount,
  sourcesOf,
  toTrackRows,
  trackNoticeOf,
  trackCountOf,
  tracksFor,
  withSystemAudioSilence
} from './meeting-tracks';
import type { TrackMeeting, TrackRowLabels } from './meeting-tracks';

const CALL: TrackMeeting = {
  status: MEETING_STATUSES.recording,
  kind: MEETING_KINDS.virtual,
  systemRecordingFile: 'm-system.wav',
  isMicrophoneMuted: false,
  isSystemMuted: false
};

const ROOM: TrackMeeting = {
  ...CALL,
  kind: MEETING_KINDS.inPerson,
  systemRecordingFile: null
};

function states(meeting: TrackMeeting, draftKind?: TrackMeeting['kind']) {
  return tracksFor(meeting, draftKind).map(track => [
    track.source,
    track.state
  ]);
}

describe('sourcesOf / trackCountOf', () => {
  it('a call records both tracks, an in-person meeting the microphone only', () => {
    expect(sourcesOf(MEETING_KINDS.virtual)).toEqual([
      AUDIO_SOURCES.microphone,
      AUDIO_SOURCES.system
    ]);
    expect(sourcesOf(MEETING_KINDS.inPerson)).toEqual([
      AUDIO_SOURCES.microphone
    ]);
    expect(trackCountOf(MEETING_KINDS.virtual)).toBe(2);
    expect(trackCountOf(MEETING_KINDS.inPerson)).toBe(1);
    expect(popupTrackCount({ kind: MEETING_KINDS.inPerson })).toBe(1);
    expect(popupTrackCount({ kind: MEETING_KINDS.virtual })).toBe(2);
  });
});

describe('tracksFor', () => {
  it('draft: previews the tracks of the picked kind, without mute toggles', () => {
    const draft = { ...CALL, status: MEETING_STATUSES.draft };
    expect(states(draft, MEETING_KINDS.virtual)).toEqual([
      ['microphone', 'ready'],
      ['system', 'ready']
    ]);
    expect(states(draft, MEETING_KINDS.inPerson)).toEqual([
      ['microphone', 'ready']
    ]);
    expect(tracksFor(draft).every(track => !track.canToggleMute)).toBe(true);
  });

  it('recording a call: both tracks are live and can be muted', () => {
    const tracks = tracksFor(CALL);
    expect(tracks.map(track => track.state)).toEqual([
      TRACK_STATES.live,
      TRACK_STATES.live
    ]);
    expect(tracks.every(track => track.canToggleMute)).toBe(true);
  });

  it('an in-person meeting never shows the system track', () => {
    expect(states(ROOM)).toEqual([['microphone', 'live']]);
    expect(states({ ...ROOM, status: MEETING_STATUSES.paused })).toEqual([
      ['microphone', 'paused']
    ]);
  });

  it('a muted track is muted (also while paused); the other keeps its state', () => {
    expect(states({ ...CALL, isSystemMuted: true })).toEqual([
      ['microphone', 'live'],
      ['system', 'muted']
    ]);
    const paused = {
      ...CALL,
      status: MEETING_STATUSES.paused,
      isMicrophoneMuted: true
    };
    expect(states(paused)).toEqual([
      ['microphone', 'muted'],
      ['system', 'paused']
    ]);
    expect(tracksFor(paused)[0]?.isMuted).toBe(true);
  });

  it('a call without system audio keeps an unavailable Others row', () => {
    const tracks = tracksFor({ ...CALL, systemRecordingFile: null });
    expect(tracks.map(track => [track.source, track.state])).toEqual([
      ['microphone', 'live'],
      ['system', 'unavailable']
    ]);
    expect(tracks[1]?.canToggleMute).toBe(false);
  });

  it('ended: no track rows', () => {
    expect(tracksFor({ ...CALL, status: MEETING_STATUSES.ended })).toEqual([]);
  });
});

describe('withSystemAudioSilence', () => {
  function silentStates(meeting: TrackMeeting, isSilent: boolean) {
    return withSystemAudioSilence(tracksFor(meeting), isSilent).map(track => [
      track.source,
      track.state
    ]);
  }

  it('turns a live Others row silent and leaves the microphone alone', () => {
    const tracks = withSystemAudioSilence(tracksFor(CALL), true);
    expect(tracks.map(track => [track.source, track.state])).toEqual([
      ['microphone', TRACK_STATES.live],
      ['system', TRACK_STATES.silent]
    ]);
    // The user can still mute the silent track.
    expect(tracks[1]?.canToggleMute).toBe(true);
  });

  it('changes nothing when call audio is heard', () => {
    expect(silentStates(CALL, false)).toEqual([
      ['microphone', 'live'],
      ['system', 'live']
    ]);
  });

  it('keeps muted, paused and unavailable rows: they already explain the silence', () => {
    expect(silentStates({ ...CALL, isSystemMuted: true }, true)[1]).toEqual([
      'system',
      'muted'
    ]);
    expect(
      silentStates({ ...CALL, status: MEETING_STATUSES.paused }, true)[1]
    ).toEqual(['system', 'paused']);
    expect(
      silentStates({ ...CALL, systemRecordingFile: null }, true)[1]
    ).toEqual(['system', 'unavailable']);
  });

  it('an in-person meeting has no Others row to mark', () => {
    expect(silentStates(ROOM, true)).toEqual([['microphone', 'live']]);
  });
});

describe('toTrackRows', () => {
  const labels: TrackRowLabels = {
    sources: {
      microphone: { name: 'You', detail: 'Microphone' },
      system: { name: 'Others', detail: 'Call audio' }
    },
    states: {
      ready: 'Ready',
      live: 'Live',
      muted: 'Muted',
      paused: 'Paused',
      unavailable: 'Not recorded',
      silent: 'No audio'
    },
    level: name => `${name} level`,
    mute: {
      microphone: { mute: 'Mute mic', unmute: 'Unmute mic' },
      system: { mute: 'Mute call', unmute: 'Unmute call' }
    }
  };

  it('words each row and names the action of its toggle', () => {
    const rows = toTrackRows(
      tracksFor({ ...CALL, isSystemMuted: true }),
      labels
    );
    expect(rows).toEqual([
      {
        source: 'microphone',
        state: 'live',
        name: 'You',
        detail: 'Microphone',
        stateLabel: 'Live',
        meterLabel: 'You level',
        canToggleMute: true,
        isMuted: false,
        muteLabel: 'Mute mic'
      },
      {
        source: 'system',
        state: 'muted',
        name: 'Others',
        detail: 'Call audio',
        stateLabel: 'Muted',
        meterLabel: 'Others level',
        canToggleMute: true,
        isMuted: true,
        muteLabel: 'Unmute call'
      }
    ]);
  });
});

describe('trackNoticeOf', () => {
  it('is null when every track records or waits normally', () => {
    expect(trackNoticeOf([])).toBeNull();
    expect(
      trackNoticeOf([
        { state: TRACK_STATES.live },
        { state: TRACK_STATES.muted }
      ])
    ).toBeNull();
  });

  it('names the first track whose state needs words', () => {
    expect(
      trackNoticeOf([
        { state: TRACK_STATES.live },
        { state: TRACK_STATES.unavailable }
      ])
    ).toBe(TRACK_STATES.unavailable);
    expect(
      trackNoticeOf([
        { state: TRACK_STATES.paused },
        { state: TRACK_STATES.silent }
      ])
    ).toBe(TRACK_STATES.silent);
  });
});
