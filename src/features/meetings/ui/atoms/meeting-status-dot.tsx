import './meeting-status-dot.css';

export const STATUS_DOT_TONES = {
  ready: 'ready',
  recording: 'recording',
  paused: 'paused',
  ended: 'ended'
} as const;

export type StatusDotTone =
  (typeof STATUS_DOT_TONES)[keyof typeof STATUS_DOT_TONES];

export const STATUS_DOT_SIZES = {
  small: 'small',
  regular: 'regular'
} as const;

export type StatusDotSize =
  (typeof STATUS_DOT_SIZES)[keyof typeof STATUS_DOT_SIZES];

export interface MeetingStatusDotProps {
  tone: StatusDotTone;
  size?: StatusDotSize;
}

/**
 * Recording state dot: red and softly pulsing while recording, amber while
 * paused, gray once ended. Decorative: the status text next to it carries the
 * meaning. The pulse stops under `prefers-reduced-motion`.
 */
export function MeetingStatusDot({
  tone,
  size = STATUS_DOT_SIZES.regular
}: MeetingStatusDotProps) {
  return (
    <span
      aria-hidden="true"
      className={`meeting-status-dot meeting-status-dot--${tone} meeting-status-dot--${size}`}
    />
  );
}
