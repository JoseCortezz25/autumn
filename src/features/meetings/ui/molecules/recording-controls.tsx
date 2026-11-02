import { MeetingControlButton } from '../atoms/meeting-control-button';
import { MeetingStatusBadge } from '../atoms/meeting-status-badge';
import type { RecordingControls } from '../../model/recording-state';
import './recording-controls.css';

export interface RecordingControlsLabels {
  record: string;
  pause: string;
  resume: string;
  stop: string;
  mute: string;
  unmute: string;
  openPopup: string;
}

export interface RecordingControlsProps {
  statusLabel: string;
  elapsed: string;
  elapsedLabel: string;
  controls: RecordingControls;
  labels: RecordingControlsLabels;
  isPending: boolean;
  onRecord: () => void;
  onPauseToggle: () => void;
  onStop: () => void;
  onMuteToggle: () => void;
  /** Shows the floating controls; the button is hidden when it does not apply. */
  canOpenPopup: boolean;
  onOpenPopup: () => void;
}

/** Status, elapsed time and icon-only recording controls on one quiet line. Pure props. */
export function RecordingControls({
  statusLabel,
  elapsed,
  elapsedLabel,
  controls,
  labels,
  isPending,
  onRecord,
  onPauseToggle,
  onStop,
  onMuteToggle,
  canOpenPopup,
  onOpenPopup
}: RecordingControlsProps) {
  const isResume = controls.pause.action === 'resume';
  const isMuted = controls.mute.action === 'unmute';
  return (
    <div className="recording-controls">
      <div className="recording-controls__status">
        <MeetingStatusBadge label={statusLabel} />
        <span
          className="recording-controls__elapsed"
          role="timer"
          aria-label={elapsedLabel}
        >
          {elapsed}
        </span>
      </div>
      <div className="recording-controls__actions">
        {controls.record.isVisible ? (
          <MeetingControlButton
            tone="record"
            icon="record"
            label={labels.record}
            disabled={isPending || !controls.record.isEnabled}
            onClick={onRecord}
          />
        ) : null}
        {controls.pause.isVisible ? (
          <MeetingControlButton
            icon={isResume ? 'play' : 'pause'}
            label={isResume ? labels.resume : labels.pause}
            disabled={isPending || !controls.pause.isEnabled}
            onClick={onPauseToggle}
          />
        ) : null}
        {controls.stop.isVisible ? (
          <MeetingControlButton
            icon="stop"
            label={labels.stop}
            disabled={isPending || !controls.stop.isEnabled}
            onClick={onStop}
          />
        ) : null}
        {controls.mute.isVisible ? (
          <MeetingControlButton
            icon={isMuted ? 'micOff' : 'mic'}
            label={isMuted ? labels.unmute : labels.mute}
            disabled={isPending || !controls.mute.isEnabled}
            onClick={onMuteToggle}
          />
        ) : null}
        {canOpenPopup ? (
          <MeetingControlButton
            icon="splitView"
            label={labels.openPopup}
            onClick={onOpenPopup}
          />
        ) : null}
      </div>
    </div>
  );
}
