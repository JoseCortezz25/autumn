import { useMeetingClock } from '../../hooks/use-meeting-clock';
import { MeetingElapsedLabel } from '../atoms/meeting-elapsed-label';

export interface MeetingClockProps {
  meeting: { activeMs: number; runningSince: number | null };
  label: string;
}

/**
 * The running timer of a meeting. It owns the one-second tick, so only this
 * label re-renders while the time counts.
 */
export function MeetingClock({ meeting, label }: MeetingClockProps) {
  const elapsed = useMeetingClock(meeting);
  return <MeetingElapsedLabel value={elapsed} label={label} />;
}
