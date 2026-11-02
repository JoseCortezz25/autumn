import { Button } from '@/shared/ui/atoms/button';
import { TranscriptionStatusLine } from '../molecules/transcription-status-line';
import type { TranscriptionView } from '../../model/transcription-view';
import {
  failureMessage,
  modelDisplayName
} from '../../model/transcription-view';
import { meetingMessages } from '../../messages';
import './transcription-section.css';

export interface TranscriptionSectionProps {
  view: TranscriptionView;
  /** Start is offered only for an ended meeting without a transcript. */
  canStart: boolean;
  actionError: string | null;
  onStart: () => void;
  onCancel: () => void;
}

const copy = meetingMessages.transcription;

/** The Transcription block above the transcript lines: one status at a time. */
export function TranscriptionSection({
  view,
  canStart,
  actionError,
  onStart,
  onCancel
}: TranscriptionSectionProps) {
  return (
    <section className="transcription-section" aria-label={copy.section}>
      {renderView(view, canStart, onStart, onCancel)}
      {actionError ? (
        <p className="transcription-section__notice" role="alert">
          {actionError}
        </p>
      ) : null}
    </section>
  );
}

function renderView(
  view: TranscriptionView,
  canStart: boolean,
  onStart: () => void,
  onCancel: () => void
) {
  const cancelButton = (
    <Button variant="ghost" size="sm" onClick={onCancel}>
      {copy.cancel}
    </Button>
  );
  switch (view.kind) {
    case 'idle':
      return canStart ? (
        <div className="transcription-section__start">
          <Button
            variant="secondary"
            size="sm"
            icon="transcript"
            onClick={onStart}
          >
            {copy.start}
          </Button>
          <p className="transcription-section__hint">{copy.startHint}</p>
        </div>
      ) : null;
    case 'queued':
      return (
        <TranscriptionStatusLine
          label={copy.queued}
          percent={null}
          progressLabel={copy.section}
          action={cancelButton}
        />
      );
    case 'preparing':
      return (
        <TranscriptionStatusLine
          label={copy.preparing}
          percent={null}
          progressLabel={copy.section}
          action={cancelButton}
        />
      );
    case 'downloading':
      return (
        <TranscriptionStatusLine
          label={`${copy.downloading(modelDisplayName(view.modelId), view.percent)}${
            view.totalMegabytes === null
              ? ''
              : ` · ${copy.downloadedOf(view.downloadedMegabytes ?? 0, view.totalMegabytes)}`
          }`}
          percent={view.percent}
          progressLabel={copy.downloading(
            modelDisplayName(view.modelId),
            view.percent
          )}
          action={cancelButton}
        />
      );
    case 'loading':
      return (
        <TranscriptionStatusLine
          label={copy.loading}
          percent={null}
          progressLabel={copy.section}
          action={cancelButton}
        />
      );
    case 'transcribing':
      return (
        <TranscriptionStatusLine
          label={copy.transcribing(view.percent)}
          percent={view.percent}
          progressLabel={copy.transcribing(view.percent)}
          action={cancelButton}
        />
      );
    case 'done':
      return (
        <div className="transcription-section__done">
          <p className="transcription-section__meta">
            {[
              copy.done,
              view.language ? copy.language(view.language) : null,
              copy.model(modelDisplayName(view.modelId))
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {canStart ? (
            <Button variant="ghost" size="sm" onClick={onStart}>
              {copy.retry}
            </Button>
          ) : null}
        </div>
      );
    case 'failed':
      return (
        <TranscriptionStatusLine
          label={failureMessage(view.errorCode)}
          percent={null}
          progressLabel={copy.section}
          isError
          action={
            canStart ? (
              <Button variant="ghost" size="sm" onClick={onStart}>
                {copy.retry}
              </Button>
            ) : null
          }
        />
      );
    case 'cancelled':
      return (
        <TranscriptionStatusLine
          label={copy.cancelled}
          percent={null}
          progressLabel={copy.section}
          action={
            canStart ? (
              <Button variant="ghost" size="sm" onClick={onStart}>
                {copy.retry}
              </Button>
            ) : null
          }
        />
      );
  }
}
