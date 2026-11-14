import { MeetingActionButton } from '../atoms/meeting-action-button';
import {
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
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
  openPopup: string;
  tracks: string;
  elapsed: string;
  unavailableHint: string;
  silentHint: string;
}

export interface RecordingPanelProps {
  status: MeetingStatus;
  /** "Recording", "Paused", "Recording ended"... announced politely on change. */
  statusLabel: string;
  elapsed: string;
  /** Kind chosen before the start (only the draft shows the picker). */
  kind: MeetingKind;
  kindOptions: ReadonlyArray<MeetingKindPickerOption<MeetingKind>>;
  tracks: readonly RecordingPanelTrack[];
  /** Duration and kind of an ended recording. */
  endedSummary: string;
  labels: RecordingPanelLabels;
  isPending: boolean;
  canOpenPopup: boolean;
  onKindChange: (kind: MeetingKind) => void;
  onStart: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMute: (source: AudioSource) => void;
  onOpenPopup: () => void;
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
  elapsed,
  kind,
  kindOptions,
  tracks,
  endedSummary,
  labels,
  isPending,
  canOpenPopup,
  onKindChange,
  onStart,
  onTogglePause,
  onStop,
  onToggleMute,
  onOpenPopup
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
          bars={track.bars}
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
          <span
            className="recording-panel__timer"
            role="timer"
            aria-label={`${labels.elapsed} ${elapsed}`}
          >
            {elapsed}
          </span>
        </div>
        {canOpenPopup ? (
          <MeetingIconButton
            icon="splitView"
            label={labels.openPopup}
            tone={ICON_BUTTON_TONES.ghost}
            onClick={onOpenPopup}
          />
        ) : null}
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
