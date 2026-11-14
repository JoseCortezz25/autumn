import { describe, expect, it } from 'vitest';
import type { MeetingSegmentDto } from '../api/meeting.contracts';
import {
  formatSegmentTime,
  toTranscriptLines,
  transcriptToText
} from './transcript-view';

function segment(
  position: number,
  startMs: number,
  overrides: Partial<MeetingSegmentDto> = {}
): MeetingSegmentDto {
  return {
    position,
    startMs,
    endMs: startMs + 1000,
    speaker: null,
    source: 'microphone',
    text: `line ${position}`,
    ...overrides
  };
}

describe('formatSegmentTime', () => {
  it('formats offsets as mm:ss', () => {
    expect(formatSegmentTime(0)).toBe('00:00');
    expect(formatSegmentTime(4_999)).toBe('00:04');
    expect(formatSegmentTime(65_000)).toBe('01:05');
    expect(formatSegmentTime(3_599_000)).toBe('59:59');
  });

  it('keeps minutes past one hour and clamps negative offsets', () => {
    expect(formatSegmentTime(3_600_000)).toBe('60:00');
    expect(formatSegmentTime(-500)).toBe('00:00');
  });
});

describe('toTranscriptLines', () => {
  it('orders segments by position and formats their start time', () => {
    const lines = toTranscriptLines([
      segment(2, 90_000),
      segment(0, 0),
      segment(1, 5_000, { speaker: 'Ana', text: 'Hello' })
    ]);
    expect(lines).toEqual([
      { key: '0', timestamp: '00:00', speaker: null, text: 'line 0' },
      { key: '1', timestamp: '00:05', speaker: 'Ana', text: 'Hello' },
      { key: '2', timestamp: '01:30', speaker: null, text: 'line 2' }
    ]);
  });

  it('returns no lines for an empty transcript and leaves the input untouched', () => {
    expect(toTranscriptLines([])).toEqual([]);
    const input = [segment(1, 0), segment(0, 0)];
    toTranscriptLines(input);
    expect(input.map(item => item.position)).toEqual([1, 0]);
  });
});

describe('toTranscriptLines with source labels', () => {
  const labels = { microphone: 'You', system: 'Others' };

  it('labels each line by its track', () => {
    const lines = toTranscriptLines(
      [
        segment(1, 2_000, { source: 'system', text: 'How are you?' }),
        segment(0, 0, { text: 'Hi' })
      ],
      labels
    );
    expect(lines.map(line => line.speaker)).toEqual(['You', 'Others']);
    expect(transcriptToText(lines)).toBe(
      '[00:00] You: Hi\n[00:02] Others: How are you?'
    );
  });

  it('keeps a stored speaker name instead of the source label', () => {
    const [line] = toTranscriptLines(
      [segment(0, 0, { source: 'system', speaker: 'Ana' })],
      labels
    );
    expect(line?.speaker).toBe('Ana');
  });

  it('adds no label without source labels (single-track meetings)', () => {
    const [line] = toTranscriptLines([segment(0, 0)], null);
    expect(line?.speaker).toBeNull();
  });
});

describe('transcriptToText', () => {
  it('writes one timestamped line per segment, with the speaker when known', () => {
    expect(
      transcriptToText([
        { key: '0', timestamp: '00:00', speaker: null, text: 'Hello.' },
        { key: '1', timestamp: '00:04', speaker: 'Ana', text: 'Ok.' }
      ])
    ).toBe('[00:00] Hello.\n[00:04] Ana: Ok.');
  });

  it('is empty for an empty transcript', () => {
    expect(transcriptToText([])).toBe('');
  });
});
