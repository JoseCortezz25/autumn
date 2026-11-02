import './transcript-entry.css';

export interface TranscriptEntryProps {
  timestamp: string;
  speaker: string | null;
  text: string;
}

export function TranscriptEntry({
  timestamp,
  speaker,
  text
}: TranscriptEntryProps) {
  return (
    <div className="transcript-entry">
      <span className="transcript-entry__time">{timestamp}</span>
      <div className="transcript-entry__body">
        {speaker ? (
          <span className="transcript-entry__speaker">{speaker}</span>
        ) : null}
        <p className="transcript-entry__text">{text}</p>
      </div>
    </div>
  );
}
