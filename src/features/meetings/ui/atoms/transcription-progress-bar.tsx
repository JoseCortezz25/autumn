import './transcription-progress-bar.css';

export interface TranscriptionProgressBarProps {
  /** 0..100. */
  percent: number;
  label: string;
}

/** Determinate progress bar; announced as a progressbar with its value. */
export function TranscriptionProgressBar({
  percent,
  label
}: TranscriptionProgressBarProps) {
  const value = Math.min(100, Math.max(0, Math.round(percent)));
  return (
    <div
      className="transcription-progress-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      <div
        className="transcription-progress-bar__fill"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
