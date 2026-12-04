import { TranscriptEntry } from './transcript-entry';
import type { TranscriptLine } from '../../model/transcript-view';
import './meeting-transcript.css';

export interface MeetingTranscriptProps {
  lines: ReadonlyArray<TranscriptLine>;
  label: string;
  /** Which model made it ("Transcribed with the Small model…"), or `null`. */
  credit: string | null;
}

/**
 * A meeting's transcript as a readable column: generous line height, a
 * bounded height that scrolls inside the block (keyboard focusable) and
 * fades at its bottom edge. Pure props.
 */
export function MeetingTranscript({
  lines,
  label,
  credit
}: MeetingTranscriptProps) {
  return (
    <div className="meeting-transcript">
      <div
        className="meeting-transcript__scroll"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <ol className="meeting-transcript__lines">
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
      {credit ? <p className="meeting-transcript__credit">{credit}</p> : null}
    </div>
  );
}
