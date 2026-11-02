import type { ReactNode } from 'react';
import { TranscriptionProgressBar } from '../atoms/transcription-progress-bar';
import './transcription-status-line.css';

export interface TranscriptionStatusLineProps {
  /** Visible text, for example "Transcribing… 42%". */
  label: string;
  /** Shown as a bar when present; omitted for states without measurable progress. */
  percent: number | null;
  /** Accessible name for the bar. */
  progressLabel: string;
  isError?: boolean;
  /** Buttons placed at the end of the line (for example Cancel). */
  action?: ReactNode;
}

/** One status sentence, an optional determinate bar, and an optional action. */
export function TranscriptionStatusLine({
  label,
  percent,
  progressLabel,
  isError = false,
  action
}: TranscriptionStatusLineProps) {
  return (
    <div className="transcription-status-line" role="status">
      <div
        className={
          isError
            ? 'transcription-status-line__row transcription-status-line__row--error'
            : 'transcription-status-line__row'
        }
      >
        <span>{label}</span>
        {action}
      </div>
      {percent === null ? null : (
        <TranscriptionProgressBar percent={percent} label={progressLabel} />
      )}
    </div>
  );
}
