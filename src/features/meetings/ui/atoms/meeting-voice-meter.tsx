import './meeting-voice-meter.css';

export interface MeetingVoiceMeterProps {
  /** Bar heights, each 0..1, left to right. */
  bars: readonly number[];
  /** Paused or muted: the bars rest flat in the muted ink. */
  resting?: boolean;
  label: string;
}

/** Thin rounded bars that rise with the microphone level; flat when resting. */
export function MeetingVoiceMeter({
  bars,
  resting = false,
  label
}: MeetingVoiceMeterProps) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={
        resting
          ? 'meeting-voice-meter meeting-voice-meter--resting'
          : 'meeting-voice-meter'
      }
    >
      {bars.map((bar, index) => (
        <span
          // Bars are positional and never reorder, so the index is a stable key.
          key={index}
          className="meeting-voice-meter__bar"
          style={{ height: `${Math.round(bar * 100)}%` }}
        />
      ))}
    </span>
  );
}
