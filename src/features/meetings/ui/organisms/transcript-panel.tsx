import { TranscriptEntry } from '../molecules/transcript-entry';
import type { TranscriptLine } from '../../model/transcript-view';
import './transcript-panel.css';

export interface TranscriptPanelProps {
  lines: ReadonlyArray<TranscriptLine>;
  label: string;
  emptyLabel: string;
}

export function TranscriptPanel({
  lines,
  label,
  emptyLabel
}: TranscriptPanelProps) {
  if (lines.length === 0) {
    return emptyLabel ? (
      <p className="transcript-panel__empty">{emptyLabel}</p>
    ) : null;
  }
  return (
    <ol className="transcript-panel" aria-label={label}>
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
  );
}
