import './meeting-track-meter.css';

/** The ink of a meter: one hue per track, neutral for the combined meter. */
export const TRACK_METER_TONES = {
  microphone: 'microphone',
  system: 'system',
  neutral: 'neutral'
} as const;

export type TrackMeterTone =
  (typeof TRACK_METER_TONES)[keyof typeof TRACK_METER_TONES];

export interface MeetingTrackMeterProps {
  /** Bar heights, each 0..1, oldest (left) to newest (right). */
  bars: readonly number[];
  tone: TrackMeterTone;
  /** Not being heard (muted, paused, not started): flat, dimmed bars. */
  isResting?: boolean;
  label: string;
}

/**
 * Scrolling level meter: slim rounded bars, one per recent reading, easing to
 * their heights in the track's color. Resting bars sit flat and dimmed.
 */
export function MeetingTrackMeter({
  bars,
  tone,
  isResting = false,
  label
}: MeetingTrackMeterProps) {
  return (
    <span
      role="img"
      aria-label={label}
      className={[
        'meeting-track-meter',
        `meeting-track-meter--${tone}`,
        isResting ? 'meeting-track-meter--resting' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {bars.map((bar, index) => (
        <span
          // Bars are positional and never reorder, so the index is a stable key.
          key={index}
          className="meeting-track-meter__bar"
          style={{ height: `${Math.round((isResting ? 0 : bar) * 100)}%` }}
        />
      ))}
    </span>
  );
}
