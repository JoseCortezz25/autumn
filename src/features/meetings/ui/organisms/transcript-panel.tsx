import { TranscriptEntry } from '../molecules/transcript-entry';
import type { TranscriptLine } from '../../model/transcript-view';
import { transcriptToText } from '../../model/transcript-view';
import { useCopyFeedback } from '@/shared/hooks/use-copy-feedback';
import { CopyButton } from '@/shared/ui/molecules/copy-button';
import './transcript-panel.css';

export interface TranscriptPanelLabels {
  copy: string;
  copied: string;
  copySubject: string;
  copyFailed: string;
}

export interface TranscriptPanelProps {
  lines: ReadonlyArray<TranscriptLine>;
  label: string;
  emptyLabel: string;
  labels: TranscriptPanelLabels;
}

const COPY_ID = 'transcript';

export function TranscriptPanel({
  lines,
  label,
  emptyLabel,
  labels
}: TranscriptPanelProps) {
  const { copiedId, lastOutcome, copy } = useCopyFeedback();

  if (lines.length === 0) {
    return emptyLabel ? (
      <p className="transcript-panel__empty">{emptyLabel}</p>
    ) : null;
  }
  return (
    <div className="transcript-panel">
      <div className="transcript-panel__actions">
        <CopyButton
          copyText={labels.copy}
          copiedText={labels.copied}
          subject={labels.copySubject}
          isCopied={copiedId === COPY_ID}
          onCopy={() => copy(COPY_ID, transcriptToText(lines))}
        />
        <span className="transcript-panel__status" role="status">
          {lastOutcome?.outcome === 'failed' ? labels.copyFailed : ''}
        </span>
      </div>
      <ol className="transcript-panel__lines" aria-label={label}>
        {lines.map(line => (
          <li key={line.key}>
            <TranscriptEntry
              timestamp={line.timestamp}
              speaker={line.speaker}
              text={line.text}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}
