import type { MouseEvent } from 'react';
import { MeetingActionButton } from '../atoms/meeting-action-button';
import { MeetingElapsedLabel } from '../atoms/meeting-elapsed-label';
import {
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import { MeetingTrackRow } from './meeting-track-row';
import type { RecordingPanelTrack } from './recording-panel';
import type { AudioSource } from '../../api/meeting.contracts';
import './meeting-popup-panel.css';

export interface MeetingPopupPanelLabels {
  bar: string;
  status: string;
  elapsed: string;
  pause: string;
  resume: string;
  stop: string;
  collapse: string;
  tracks: string;
  unavailableHint: string;
  silentHint: string;
  shortcuts: { pause: string; mute: string; muteSystem: string };
  withShortcut: (label: string, shortcut: string) => string;
}

export interface MeetingPopupPanelProps {
  isPaused: boolean;
  elapsed: string;
  tracks: readonly RecordingPanelTrack[];
  labels: MeetingPopupPanelLabels;
  isPending: boolean;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMute: (source: AudioSource) => void;
  onCollapse: () => void;
  /** Starts the window drag from the card background (never from a button). */
  onDragStart: () => void;
}

/**
 * The expanded floating card: status and timer, one row per track (identifier,
 * meter, mute) and labelled Pause/Resume and Stop. The card background drags
 * the window. Pure props.
 */
export function MeetingPopupPanel({
  isPaused,
  elapsed,
  tracks,
  labels,
  isPending,
  onTogglePause,
  onStop,
  onToggleMute,
  onCollapse,
  onDragStart
}: MeetingPopupPanelProps) {
  function handleMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('button')) {
      return;
    }
    onDragStart();
  }

  const pauseLabel = isPaused ? labels.resume : labels.pause;
  return (
    <div
      className={
        isPaused
          ? 'meeting-popup-panel meeting-popup-panel--paused'
          : 'meeting-popup-panel'
      }
      role="group"
      aria-label={labels.bar}
      onMouseDown={handleMouseDown}
    >
      <div className="meeting-popup-panel__header">
        <MeetingStatusDot tone={isPaused ? 'paused' : 'recording'} />
        <span className="meeting-popup-panel__status" aria-live="polite">
          {labels.status}
        </span>
        <MeetingElapsedLabel value={elapsed} label={labels.elapsed} />
        <span className="meeting-popup-panel__spacer" />
        <MeetingIconButton
          icon="collapse"
          label={labels.collapse}
          tone={ICON_BUTTON_TONES.ghost}
          onClick={onCollapse}
        />
      </div>
      <div
        className="meeting-popup-panel__tracks"
        role="group"
        aria-label={labels.tracks}
      >
        {tracks.map(track => {
          const shortcut =
            track.source === 'microphone'
              ? labels.shortcuts.mute
              : labels.shortcuts.muteSystem;
          return (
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
              muteShortcut={shortcut}
              muteTitle={labels.withShortcut(track.muteLabel, shortcut)}
              isMuteDisabled={isPending}
              density="compact"
              onToggleMute={() => onToggleMute(track.source)}
            />
          );
        })}
      </div>
      <div className="meeting-popup-panel__actions">
        <MeetingActionButton
          icon={isPaused ? 'play' : 'pause'}
          variant="neutral"
          label={pauseLabel}
          title={labels.withShortcut(pauseLabel, labels.shortcuts.pause)}
          shortcut={labels.shortcuts.pause}
          isBlock
          disabled={isPending}
          onClick={onTogglePause}
        />
        <MeetingActionButton
          icon="stopSquare"
          variant="stop"
          label={labels.stop}
          isBlock
          disabled={isPending}
          onClick={onStop}
        />
      </div>
    </div>
  );
}
