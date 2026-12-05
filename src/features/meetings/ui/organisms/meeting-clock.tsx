import { useMeetingClock } from '../../hooks/use-meeting-clock';
import { MeetingElapsedLabel } from '../atoms/meeting-elapsed-label';

export interface MeetingClockProps {
  meeting: { activeMs: number; runningSince: number | null };
  label: string;
  /** False while the time is not on screen (hidden popup): the tick pauses. */
  isTicking?: boolean;
}

/**
 * The running timer of a meeting. It owns the one-second tick, so only this
 * label re-renders while the time counts.
 */
export function MeetingClock({
  meeting,
  label,
  isTicking = true
}: MeetingClockProps) {
  const elapsed = useMeetingClock(meeting, isTicking);
  return <MeetingElapsedLabel value={elapsed} label={label} />;
}
