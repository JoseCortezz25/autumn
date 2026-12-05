import './transcription-progress-bar.css';

export interface TranscriptionProgressBarProps {
  /** 0..100, or `null` for a step that cannot be measured (indeterminate). */
  percent: number | null;
  label: string;
}

/**
 * A thin progress line. Determinate: announced with its value, filled by a
 * transform (no layout work per update). Indeterminate: a short segment
 * glides along it; under reduced motion the whole line turns dotted
 * instead, so a still segment is never read as a percentage.
 */
export function TranscriptionProgressBar({
  percent,
  label
}: TranscriptionProgressBarProps) {
  const value =
    percent === null ? null : Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <div
      className={
        value === null
          ? 'transcription-progress-bar transcription-progress-bar--indeterminate'
          : 'transcription-progress-bar'
      }
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
    >
      <div
        className="transcription-progress-bar__fill"
        style={
          value === null ? undefined : { transform: `scaleX(${value / 100})` }
        }
      />
    </div>
  );
}
