import type { MouseEvent } from 'react';
import { MeetingElapsedLabel } from '../atoms/meeting-elapsed-label';
import {
  ICON_BUTTON_TONES,
  MeetingIconButton
} from '../atoms/meeting-icon-button';
import { MeetingStatusDot } from '../atoms/meeting-status-dot';
import { MeetingTrackMeter } from '../atoms/meeting-track-meter';
import './meeting-popup-compact.css';

export interface MeetingPopupCompactLabels {
  bar: string;
  status: string;
  elapsed: string;
  level: string;
  stop: string;
  expand: string;
}

export interface MeetingPopupCompactProps {
  isPaused: boolean;
  elapsed: string;
  /** Combined meter (the louder track per reading), 0..1 each. */
  levelBars: readonly number[];
  /** Nothing is being heard (paused or every track muted). */
  isResting: boolean;
  labels: MeetingPopupCompactLabels;
  isPending: boolean;
  onStop: () => void;
  onExpand: () => void;
  /** Starts the window drag from the pill background (never from a button). */
  onDragStart: () => void;
}

/**
 * The small floating pill: recording dot, timer, one combined meter, Stop and
 * Expand. The whole pill drags the window. Pure props.
 */
export function MeetingPopupCompact({
  isPaused,
  elapsed,
  levelBars,
  isResting,
  labels,
  isPending,
  onStop,
  onExpand,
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
        <MeetingElapsedLabel value={elapsed} label={labels.elapsed} />
      </span>
      <MeetingTrackMeter
        bars={levelBars}
        tone="neutral"
        isResting={isResting}
        label={labels.level}
      />
      <MeetingIconButton
        icon="stopSquare"
        label={labels.stop}
        tone={ICON_BUTTON_TONES.stop}
        disabled={isPending}
        onClick={onStop}
      />
      <MeetingIconButton
        icon="expand"
        label={labels.expand}
        tone={ICON_BUTTON_TONES.ghost}
        onClick={onExpand}
      />
    </div>
  );
}
