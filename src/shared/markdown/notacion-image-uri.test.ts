import { describe, expect, it } from 'vitest';
import {
  buildImageMarkdown,
  buildImageUri,
  parseImageUri
} from './notacion-image-uri';

const ID = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';

describe('notacion image URIs', () => {
  it('round-trips an image id', () => {
    expect(parseImageUri(buildImageUri(ID))).toBe(ID);
    expect(parseImageUri(`notacion-image://${ID.toUpperCase()}/`)).toBe(ID);
  });

  it('rejects other schemes, traversal, and malformed ids', () => {
    expect(parseImageUri(`https://example.com/${ID}`)).toBeNull();
    expect(parseImageUri('notacion-image://../../etc/passwd')).toBeNull();
    expect(parseImageUri('notacion-image://not-a-uuid')).toBeNull();
    expect(parseImageUri(`file:///${ID}`)).toBeNull();
  });

  it('builds markdown with sanitized alt text', () => {
    expect(buildImageMarkdown(ID)).toBe(`![](notacion-image://${ID})`);
    expect(buildImageMarkdown(ID, 'a [b]\nc')).toBe(
      `![a  b  c](notacion-image://${ID})`
    );
  });
});
