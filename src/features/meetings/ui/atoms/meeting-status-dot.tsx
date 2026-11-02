import './meeting-status-dot.css';

export const STATUS_DOT_TONES = {
  recording: 'recording',
  paused: 'paused'
} as const;

export type StatusDotTone =
  (typeof STATUS_DOT_TONES)[keyof typeof STATUS_DOT_TONES];

export interface MeetingStatusDotProps {
  tone: StatusDotTone;
  label: string;
}

/** Colored dot showing whether the meeting records or is paused. */
export function MeetingStatusDot({ tone, label }: MeetingStatusDotProps) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`meeting-status-dot meeting-status-dot--${tone}`}
    />
  );
}
