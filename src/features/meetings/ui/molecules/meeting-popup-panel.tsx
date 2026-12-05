import type { MouseEvent, ReactNode, Ref } from 'react';
import { MeetingActionButton } from '../atoms/meeting-action-button';
import {
  ICON_BUTTON_SIZES,
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import { MeetingTrackRow } from './meeting-track-row';
import type { AudioSource } from '../../api/meeting.contracts';
import type { TrackRow } from '../../model/meeting-tracks';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import './meeting-popup-panel.css';

export interface MeetingPopupPanelLabels {
  bar: string;
  status: string;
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
  /** The running timer (its own component, so its ticks re-render only it). */
  timer: ReactNode;
  tracks: readonly TrackRow[];
  /** Feeds each track's meter (see `useMeetingLevel`). */
  meterRefs?: Readonly<Record<AudioSource, Ref<VoiceMeterHandle>>>;
  labels: MeetingPopupPanelLabels;
  isPending: boolean;
  onTogglePause: () => void;
  onStop: () => void;
  onToggleMute: (source: AudioSource) => void;
  onCollapse: () => void;
  /** The Collapse button, so focus can follow it into the other layout. */
  toggleRef?: Ref<HTMLButtonElement>;
  /** Starts the window drag from the card background (never from a button). */
  onDragStart: () => void;
}

/**
 * The expanded floating card, in the block's language: live dot and timer
 * (the status word is announced), one row per track (identifier, meter,
 * mute) and labelled Pause/Resume and Stop. The card background drags the
 * window. Pure props.
 */
export function MeetingPopupPanel({
  isPaused,
  timer,
  tracks,
  meterRefs,
  labels,
  isPending,
  onTogglePause,
  onStop,
  onToggleMute,
  onCollapse,
  toggleRef,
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
        {timer}
        <span className="meeting-popup-panel__spacer" />
        <MeetingIconButton
          icon="collapse"
          label={labels.collapse}
          tone={ICON_BUTTON_TONES.ghost}
          size={ICON_BUTTON_SIZES.small}
          onClick={onCollapse}
          ref={toggleRef}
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
              meterRef={meterRefs?.[track.source]}
              meterLabel={track.meterLabel}
              unavailableHint={labels.unavailableHint}
              silentHint={labels.silentHint}
              canToggleMute={track.canToggleMute}
              isMuted={track.isMuted}
              muteLabel={track.muteLabel}
              muteShortcut={shortcut}
              muteTitle={labels.withShortcut(track.muteLabel, shortcut)}
              isMuteDisabled={isPending}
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
