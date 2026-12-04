import {
  AUDIO_SOURCES,
  MEETING_KINDS,
  MEETING_STATUSES
} from '../api/meeting.contracts';
import type {
  AudioSource,
  MeetingDto,
  MeetingKind
} from '../api/meeting.contracts';

/**
 * What one track row shows:
 * - ready: before the recording starts (the track will be recorded).
 * - live: recording and heard.
 * - muted: recording, written as silence.
 * - paused: the whole recording is paused.
 * - unavailable: a call whose system audio could not be captured (permission).
 * - silent: recording and unmuted, but the call audio is exact digital silence
 *   (the tap is most likely denied the System Audio Recording permission).
 */
export const TRACK_STATES = {
  ready: 'ready',
  live: 'live',
  muted: 'muted',
  paused: 'paused',
  unavailable: 'unavailable',
  silent: 'silent'
} as const;

export type TrackState = (typeof TRACK_STATES)[keyof typeof TRACK_STATES];

export interface TrackView {
  source: AudioSource;
  state: TrackState;
  /** The mute toggle is shown (and works) only while the track records. */
  canToggleMute: boolean;
  isMuted: boolean;
}

export type TrackMeeting = Pick<
  MeetingDto,
  | 'status'
  | 'kind'
  | 'systemRecordingFile'
  | 'isMicrophoneMuted'
  | 'isSystemMuted'
>;

/** The sources a kind records: a call adds system audio ("Others"). */
export function sourcesOf(kind: MeetingKind): AudioSource[] {
  return kind === MEETING_KINDS.virtual
    ? [AUDIO_SOURCES.microphone, AUDIO_SOURCES.system]
    : [AUDIO_SOURCES.microphone];
}

/** Track rows a kind shows: 1 in person, 2 for a call. */
export function trackCountOf(kind: MeetingKind): number {
  return sourcesOf(kind).length;
}

/**
 * The track rows of a meeting. A draft shows the tracks the chosen kind
 * (`draftKind`, the picker's value) will record; a recording shows the stored
 * kind's tracks; an ended meeting shows none. An in-person meeting never shows
 * the system track. A call whose system capture failed keeps its Others row,
 * as `unavailable`, so the user sees the other side is not being heard.
 */
export function tracksFor(
  meeting: TrackMeeting,
  draftKind: MeetingKind = meeting.kind
): TrackView[] {
  if (meeting.status === MEETING_STATUSES.ended) {
    return [];
  }
  if (meeting.status === MEETING_STATUSES.draft) {
    return sourcesOf(draftKind).map(source => ({
      source,
      state: TRACK_STATES.ready,
      canToggleMute: false,
      isMuted: false
    }));
  }
  const isPaused = meeting.status === MEETING_STATUSES.paused;
  return sourcesOf(meeting.kind).map(source => {
    const isMuted =
      source === AUDIO_SOURCES.microphone
        ? meeting.isMicrophoneMuted
        : meeting.isSystemMuted;
    if (
      source === AUDIO_SOURCES.system &&
      meeting.systemRecordingFile === null
    ) {
      return {
        source,
        state: TRACK_STATES.unavailable,
        canToggleMute: false,
        isMuted: false
      };
    }
    const state = isMuted
      ? TRACK_STATES.muted
      : isPaused
        ? TRACK_STATES.paused
        : TRACK_STATES.live;
    return { source, state, canToggleMute: true, isMuted };
  });
}

/**
 * Marks the live system track `silent` when the recording reports that call
 * audio is exact digital silence (`isSystemAudioSilent` from the level read).
 * Only a live track changes: muted, paused and unavailable rows already say why
 * nothing is heard.
 */
export function withSystemAudioSilence(
  tracks: readonly TrackView[],
  isSystemAudioSilent: boolean
): TrackView[] {
  return tracks.map(track =>
    isSystemAudioSilent &&
    track.source === AUDIO_SOURCES.system &&
    track.state === TRACK_STATES.live
      ? { ...track, state: TRACK_STATES.silent }
      : track
  );
}

/** Number of track rows the popup's expanded card needs for a meeting. */
export function popupTrackCount(meeting: Pick<MeetingDto, 'kind'>): number {
  return trackCountOf(meeting.kind);
}

/** Everything a track row renders, already worded. */
export interface TrackRow {
  source: AudioSource;
  state: TrackState;
  name: string;
  detail: string;
  stateLabel: string;
  meterLabel: string;
  canToggleMute: boolean;
  isMuted: boolean;
  /** Names the action the toggle performs: mute, or unmute when muted. */
  muteLabel: string;
}

export interface TrackRowLabels {
  sources: Readonly<Record<AudioSource, { name: string; detail: string }>>;
  states: Readonly<Record<TrackState, string>>;
  level: (name: string) => string;
  mute: Readonly<Record<AudioSource, { mute: string; unmute: string }>>;
}

/**
 * Words for each track view. The meters are fed apart from these rows (see
 * `useMeetingLevel`), so a level reading never rebuilds them.
 */
export function toTrackRows(
  tracks: readonly TrackView[],
  labels: TrackRowLabels
): TrackRow[] {
  return tracks.map(track => {
    const { name, detail } = labels.sources[track.source];
    const mute = labels.mute[track.source];
    return {
      source: track.source,
      state: track.state,
      name,
      detail,
      stateLabel: labels.states[track.state],
      meterLabel: labels.level(name),
      canToggleMute: track.canToggleMute,
      isMuted: track.isMuted,
      muteLabel: track.isMuted ? mute.unmute : mute.mute
    };
  });
}

/**
 * The track whose state needs words below the controls (call audio not
 * recorded, or captured as silence), or `null` when every track is fine.
 */
export function trackNoticeOf(
  tracks: readonly Pick<TrackView, 'state'>[]
): typeof TRACK_STATES.unavailable | typeof TRACK_STATES.silent | null {
  for (const track of tracks) {
    if (
      track.state === TRACK_STATES.unavailable ||
      track.state === TRACK_STATES.silent
    ) {
      return track.state;
    }
  }
  return null;
}
