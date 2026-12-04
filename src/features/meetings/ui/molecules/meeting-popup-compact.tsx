import type { MouseEvent, ReactNode, Ref } from 'react';
import {
  ICON_BUTTON_SIZES,
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import { MeetingTrackMeter } from '../atoms/meeting-track-meter';
import type { VoiceMeterHandle } from '../../model/voice-meter';
import './meeting-popup-compact.css';

export interface MeetingPopupCompactLabels {
  bar: string;
  status: string;
  level: string;
  stop: string;
  expand: string;
}

export interface MeetingPopupCompactProps {
  isPaused: boolean;
  /** The running timer (its own component, so its ticks re-render only it). */
  timer: ReactNode;
  /** Feeds the combined meter (the louder track per reading). */
  meterRef?: Ref<VoiceMeterHandle>;
  /** Nothing is being heard (paused or every track muted). */
  isResting: boolean;
  labels: MeetingPopupCompactLabels;
  isPending: boolean;
  onStop: () => void;
  onExpand: () => void;
  /** The Expand button, so focus can follow it into the other layout. */
  toggleRef?: Ref<HTMLButtonElement>;
  /** Starts the window drag from the pill background (never from a button). */
  onDragStart: () => void;
}

/**
 * The small floating pill, the block's live row in miniature: recording
 * dot, timer, one combined meter, Stop and Expand. The whole pill drags the
 * window. Pure props.
 */
export function MeetingPopupCompact({
  isPaused,
  timer,
  meterRef,
  isResting,
  labels,
  isPending,
  onStop,
  onExpand,
  toggleRef,
  onDragStart
}: MeetingPopupCompactProps) {
  function handleMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('button')) {
      return;
    }
    onDragStart();
  }

  return (
    <div
      className={
        isPaused
          ? 'meeting-popup-compact meeting-popup-compact--paused'
          : 'meeting-popup-compact'
      }
      role="group"
      aria-label={labels.bar}
      onMouseDown={handleMouseDown}
    >
      <span className="meeting-popup-compact__state" title={labels.status}>
        <MeetingStatusDot tone={isPaused ? 'paused' : 'recording'} />
        <span className="meeting-popup-compact__status" aria-live="polite">
          {labels.status}
        </span>
        {timer}
      </span>
      <MeetingTrackMeter
        ref={meterRef}
        tone="neutral"
        isResting={isResting}
        label={labels.level}
      />
      <MeetingIconButton
        icon="stopSquare"
        label={labels.stop}
        tone={ICON_BUTTON_TONES.stop}
        size={ICON_BUTTON_SIZES.small}
        disabled={isPending}
        onClick={onStop}
      />
      <MeetingIconButton
        icon="expand"
        label={labels.expand}
        tone={ICON_BUTTON_TONES.ghost}
        size={ICON_BUTTON_SIZES.small}
        onClick={onExpand}
        ref={toggleRef}
      />
    </div>
  );
}
