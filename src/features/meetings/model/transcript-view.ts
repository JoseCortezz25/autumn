import type { MeetingSegmentDto } from '../api/meeting.contracts';

export interface TranscriptLine {
  key: string;
  timestamp: string;
  speaker: string | null;
  text: string;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** `mm:ss` for a millisecond offset; negative offsets clamp to zero. */
export function formatSegmentTime(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / MS_PER_SECOND);
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Segments in transcript order (by position), as display lines. Input is not mutated. */
export function toTranscriptLines(
  segments: ReadonlyArray<MeetingSegmentDto>
): TranscriptLine[] {
  return [...segments]
    .sort((left, right) => left.position - right.position)
    .map(segment => ({
      key: String(segment.position),
      timestamp: formatSegmentTime(segment.startMs),
      speaker: segment.speaker,
      text: segment.text
    }));
}
