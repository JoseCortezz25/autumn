import type { ReactNode, Ref } from 'react';
import { MeetingActionButton } from '../atoms/meeting-action-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import type { StatusDotTone } from '../atoms/meeting-status-dot';
import { MeetingKindPicker } from './meeting-kind-picker';
import type { MeetingKindPickerOption } from './meeting-kind-picker';
import { MeetingTrackRow } from './meeting-track-row';
import type {
  AudioSource,
  MeetingKind,
  MeetingStatus
} from '../../api/meeting.contracts';
import { MEETING_STATUSES } from '../../api/meeting.contracts';
import type { TrackRow } from '../../model/meeting-tracks';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import './recording-panel.css';

/** One track row of the panel (worded by `toTrackRows`). */
export type RecordingPanelTrack = TrackRow;

export interface RecordingPanelLabels {
  panel: string;
  readyTitle: string;
  readyHint: string;
  kindLegend: string;
  start: string;
  starting: string;
  pause: string;
  resume: string;
  stop: string;
  tracks: string;
  unavailableHint: string;
  silentHint: string;
}

export interface RecordingPanelProps {
  status: MeetingStatus;
  /** "Recording", "Paused", "Recording ended"... announced politely on change. */
  statusLabel: string;
  /** The running timer (its own component, so its ticks re-render only it). */
  timer: ReactNode;
  /** Kind chosen before the start (only the draft shows the picker). */
  kind: MeetingKind;
  kindOptions: ReadonlyArray<MeetingKindPickerOption<MeetingKind>>;
  tracks: readonly RecordingPanelTrack[];
  /** Feeds each track's meter (see `useMeetingLevel`). */
  meterRefs?: Readonly<Record<AudioSource, Ref<VoiceMeterHandle>>>;
  /** Duration and kind of an ended recording. */
  endedSummary: string;
  labels: RecordingPanelLabels;
  isPending: boolean;
  onKindChange: (kind: MeetingKind) => void;
  onStart: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMute: (source: AudioSource) => void;
}

const DOT_TONES: Record<MeetingStatus, StatusDotTone> = {
  draft: 'ready',
  recording: 'recording',
  paused: 'paused',
  ended: 'ended'
};

/**
 * The recording block of a meeting note. Before the start: the meeting kind
 * and the tracks it will record, with one clear Start action. While recording
 * or paused: a prominent status (pulsing dot, label, timer), one row per track
 * (identifier, live meter, mute) and labelled Pause/Resume and Stop. Once
 * ended: one quiet summary line. Pure props.
 */
export function RecordingPanel({
  status,
  statusLabel,
  timer,
  kind,
  kindOptions,
  tracks,
  meterRefs,
  endedSummary,
  labels,
  isPending,
  onKindChange,
  onStart,
  onTogglePause,
  onStop,
  onToggleMute
}: RecordingPanelProps) {
  if (status === MEETING_STATUSES.ended) {
    return (
      <section
        className="recording-panel recording-panel--ended"
        aria-label={labels.panel}
      >
        <MeetingStatusDot tone="ended" size="small" />
        <span className="recording-panel__ended-title" aria-live="polite">
          {statusLabel}
        </span>
        <span className="recording-panel__ended-summary">{endedSummary}</span>
      </section>
    );
  }

  const trackRows = (
    <div
      className="recording-panel__tracks"
      role="group"
      aria-label={labels.tracks}
    >
      {tracks.map(track => (
        <MeetingTrackRow
          key={track.source}
          source={track.source}
          state={track.state}
          name={track.name}
          detail={track.detail}
          stateLabel={track.stateLabel}
          meterRef={meterRefs?.[track.source]}
          meterLabel={track.meterLabel}
          unavailableHint={labels.unavailableHint}
          silentHint={labels.silentHint}
          canToggleMute={track.canToggleMute}
          isMuted={track.isMuted}
          muteLabel={track.muteLabel}
          isMuteDisabled={isPending}
          onToggleMute={() => onToggleMute(track.source)}
        />
      ))}
    </div>
  );

  if (status === MEETING_STATUSES.draft) {
    return (
      <section
        className="recording-panel recording-panel--draft"
        aria-label={labels.panel}
      >
        <div className="recording-panel__intro">
          <h2 className="recording-panel__title">{labels.readyTitle}</h2>
          <p className="recording-panel__hint">{labels.readyHint}</p>
        </div>
        <MeetingKindPicker<MeetingKind>
          legend={labels.kindLegend}
          options={kindOptions}
          value={kind}
          disabled={isPending}
          onChange={onKindChange}
        />
        {trackRows}
        <div className="recording-panel__start">
          <MeetingActionButton
            icon="record"
            variant="record"
            size="large"
            label={isPending ? labels.starting : labels.start}
            disabled={isPending}
            onClick={onStart}
          />
          <span className="recording-panel__status" aria-live="polite">
            {isPending ? labels.starting : ''}
          </span>
        </div>
      </section>
    );
  }

  const isPaused = status === MEETING_STATUSES.paused;
  return (
    <section
      className={`recording-panel recording-panel--${status}`}
      aria-label={labels.panel}
    >
      <div className="recording-panel__header">
        <div className="recording-panel__state">
          <MeetingStatusDot tone={DOT_TONES[status]} />
          <span className="recording-panel__state-label" aria-live="polite">
            {statusLabel}
          </span>
          <span className="recording-panel__timer">{timer}</span>
        </div>
      </div>
      {trackRows}
      <div className="recording-panel__actions">
        <MeetingActionButton
          icon={isPaused ? 'play' : 'pause'}
          variant="neutral"
          label={isPaused ? labels.resume : labels.pause}
          disabled={isPending}
          onClick={onTogglePause}
        />
        <MeetingActionButton
          icon="stopSquare"
          variant="stop"
          label={labels.stop}
          disabled={isPending}
          onClick={onStop}
        />
      </div>
    </section>
  );
}
