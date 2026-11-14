import type { AudioSource, MeetingSegmentDto } from '../api/meeting.contracts';

export interface TranscriptLine {
  key: string;
  timestamp: string;
  /** Who spoke: the stored speaker, else the source label ("You" / "Others"). */
  speaker: string | null;
  text: string;
}

/** Display names of the two tracks, from `messages.ts`. */
export type SourceLabels = Readonly<Record<AudioSource, string>>;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** `mm:ss` for a millisecond offset; negative offsets clamp to zero. */
export function formatSegmentTime(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / MS_PER_SECOND);
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Segments in transcript order (by position), as display lines. Input is not
 * mutated. A stored speaker name wins; otherwise, when `sourceLabels` is given,
 * the line is labelled by its track ("You" for the microphone, "Others" for
 * system audio). Pass `null` for a meeting without a system track (legacy or
 * microphone-only): its single track holds everyone, so a source label would
 * be wrong.
 */
export function toTranscriptLines(
  segments: ReadonlyArray<MeetingSegmentDto>,
  sourceLabels: SourceLabels | null = null
): TranscriptLine[] {
  return [...segments]
    .sort((left, right) => left.position - right.position)
    .map(segment => ({
      key: String(segment.position),
      timestamp: formatSegmentTime(segment.startMs),
      speaker:
        segment.speaker ??
        (sourceLabels === null ? null : sourceLabels[segment.source]),
      text: segment.text
    }));
}

/**
 * The whole transcript as plain text, one `[mm:ss] Speaker: text` line per
 * segment (the speaker only when known), ready for the clipboard.
 */
export function transcriptToText(lines: ReadonlyArray<TranscriptLine>): string {
  return lines
    .map(line =>
      line.speaker
        ? `[${line.timestamp}] ${line.speaker}: ${line.text}`
        : `[${line.timestamp}] ${line.text}`
    )
    .join('\n');
}
