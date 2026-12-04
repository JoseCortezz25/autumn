import './transcript-entry.css';

export interface TranscriptEntryProps {
  timestamp: string;
  speaker: string | null;
  text: string;
}

/** One transcript line: who and when in small muted type, then the words. */
export function TranscriptEntry({
  timestamp,
  speaker,
  text
}: TranscriptEntryProps) {
  return (
    <div className="transcript-entry">
      <p className="transcript-entry__meta">
        {speaker ? (
          <span className="transcript-entry__speaker">{speaker}</span>
        ) : null}
        <span className="transcript-entry__time">{timestamp}</span>
      </p>
      <p className="transcript-entry__text">{text}</p>
    </div>
  );
}
