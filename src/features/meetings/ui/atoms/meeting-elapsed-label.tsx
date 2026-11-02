import './meeting-elapsed-label.css';

export interface MeetingElapsedLabelProps {
  value: string;
  label: string;
}

/** Elapsed `mm:ss` in tabular figures so the digits do not shift while counting. */
export function MeetingElapsedLabel({
  value,
  label
}: MeetingElapsedLabelProps) {
  return (
    <span role="timer" aria-label={label} className="meeting-elapsed-label">
      {value}
    </span>
  );
}
