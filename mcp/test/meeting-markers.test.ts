import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  meetingMarker,
  meetingMarkerIds,
  parseMeetingMarkerLine,
  prependMeetingMarker
} from '../src/features/notes/meeting-markers';

const vectorsSchema = z.object({
  parse: z.array(
    z.object({ name: z.string(), line: z.string(), id: z.string().nullable() })
  ),
  ids: z.array(
    z.object({
      name: z.string(),
      content: z.string(),
      ids: z.array(z.string())
    })
  ),
  prepend: z.array(
    z.object({
      name: z.string(),
      content: z.string(),
      id: z.string(),
      expected: z.string()
    })
  )
});

const vectors = vectorsSchema.parse(
  JSON.parse(
    readFileSync(
      resolve(
        import.meta.dir,
        '../../docs/contracts/meeting-marker-vectors.json'
      ),
      'utf8'
    )
  )
);

describe('meeting markers (shared vectors)', () => {
  for (const vector of vectors.parse) {
    test(`parse: ${vector.name}`, () => {
      expect(parseMeetingMarkerLine(vector.line)).toBe(vector.id);
    });
  }
  for (const vector of vectors.ids) {
    test(`ids: ${vector.name}`, () => {
      expect(meetingMarkerIds(vector.content)).toEqual(vector.ids);
    });
  }
  for (const vector of vectors.prepend) {
    test(`prepend: ${vector.name}`, () => {
      expect(prependMeetingMarker(vector.content, vector.id)).toBe(
        vector.expected
      );
    });
  }
  test('the built marker parses back', () => {
    const id = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    expect(parseMeetingMarkerLine(meetingMarker(id))).toBe(id);
  });
});
