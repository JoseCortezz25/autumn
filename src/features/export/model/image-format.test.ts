import { describe, expect, it } from 'vitest';
import { detectImageFormat, isPdfEmbeddable } from './image-format';

function bytesOf(...parts: Array<string | number[]>): Uint8Array {
  const values = parts.flatMap(part =>
    typeof part === 'string'
      ? Array.from(part, character => character.charCodeAt(0))
      : part
  );
  return new Uint8Array(values);
}

describe('detectImageFormat', () => {
  it('recognizes the four stored formats by signature', () => {
    expect(
      detectImageFormat(bytesOf([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0]))
    ).toBe('png');
    expect(detectImageFormat(bytesOf([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(detectImageFormat(bytesOf('GIF89a', [0, 0]))).toBe('gif');
    expect(detectImageFormat(bytesOf('GIF87a'))).toBe('gif');
    expect(detectImageFormat(bytesOf('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toBe(
      'webp'
    );
  });

  it('rejects anything else', () => {
    expect(detectImageFormat(bytesOf('<svg xmlns='))).toBeNull();
    expect(detectImageFormat(bytesOf('RIFF', [1, 2, 3, 4], 'WAVE'))).toBeNull();
    expect(detectImageFormat(new Uint8Array())).toBeNull();
  });
});

describe('isPdfEmbeddable', () => {
  it('embeds PNG and JPEG only', () => {
    expect(isPdfEmbeddable('png')).toBe(true);
    expect(isPdfEmbeddable('jpeg')).toBe(true);
    expect(isPdfEmbeddable('gif')).toBe(false);
    expect(isPdfEmbeddable('webp')).toBe(false);
  });
});
