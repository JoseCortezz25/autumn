import { describe, expect, it } from 'vitest';
import { meetingMarker, parseMeetingMarkerLine } from './meeting-marker';
import vectorsJson from '../../../../docs/contracts/meeting-marker-vectors.json';

interface Vectors {
  parse: { name: string; line: string; id: string | null }[];
}

/** Same file the Rust core and the MCP server are tested against. */
const vectors: Vectors = vectorsJson;

describe('meeting markers', () => {
  it.each(vectors.parse)('parses "$name" like the shared vectors', vector => {
    expect(parseMeetingMarkerLine(vector.line)).toBe(vector.id);
  });

  it('builds a marker that parses back', () => {
    const id = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    expect(parseMeetingMarkerLine(meetingMarker(id))).toBe(id);
  });
});
