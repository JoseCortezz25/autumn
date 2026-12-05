import { Button } from '@/shared/ui/atoms/button';
import { TranscriptionProgressBar } from '../atoms/transcription-progress-bar';
import { TRANSCRIPTION_LINE_TONES } from '../../model/transcription-line';
import type { TranscriptionLineTone } from '../../model/transcription-line';
import './meeting-transcription-line.css';

export interface MeetingTranscriptionLineProps {
  tone: TranscriptionLineTone;
  label: string;
  detail: string | null;
  /** 0..100, or `null` for a step that cannot be measured. */
  percent: number | null;
  /** Accessible name of the progress line. */
  progressLabel: string;
  /** Text of the line's one action, or `null` for none. */
  actionLabel: string | null;
  onAction: () => void;
}

/**
 * Where the transcription stands, inline between the row and the notes: an
 * offer to transcribe, a label over a thin progress line with Cancel, or
 * why there is no transcript with Retry. Never a boxed section. Pure props.
 */
export function MeetingTranscriptionLine({
  tone,
  label,
  detail,
  percent,
  progressLabel,
  actionLabel,
  onAction
}: MeetingTranscriptionLineProps) {
  if (tone === TRANSCRIPTION_LINE_TONES.offer) {
    return (
      <div className="meeting-transcription-line meeting-transcription-line--offer">
        {actionLabel ? (
          <Button
            variant="secondary"
            size="sm"
            icon="transcript"
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        ) : null}
        <span className="meeting-transcription-line__label">{label}</span>
      </div>
    );
  }
  const isProgress = tone === TRANSCRIPTION_LINE_TONES.progress;
  return (
    <div
      className={`meeting-transcription-line meeting-transcription-line--${tone}`}
    >
      <div className="meeting-transcription-line__row">
        <span
          className="meeting-transcription-line__label"
          role={tone === TRANSCRIPTION_LINE_TONES.error ? 'alert' : 'status'}
        >
          {label}
          {detail ? (
            <span className="meeting-transcription-line__detail">{detail}</span>
          ) : null}
        </span>
        {actionLabel ? (
          <Button variant="ghost" size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        ) : null}
      </div>
      {isProgress ? (
        <TranscriptionProgressBar percent={percent} label={progressLabel} />
      ) : null}
    </div>
  );
}
