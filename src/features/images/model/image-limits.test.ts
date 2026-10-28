import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES, validateImageFile } from './image-limits';

describe('validateImageFile', () => {
  it('accepts allow-listed raster images within the size limit', () => {
    expect(validateImageFile({ type: 'image/png', size: 10 })).toBeNull();
    expect(
      validateImageFile({ type: 'image/webp', size: MAX_IMAGE_BYTES })
    ).toBeNull();
  });

  it('rejects svg, unknown types, empty and oversized files', () => {
    expect(validateImageFile({ type: 'image/svg+xml', size: 10 })).toBe(
      'unsupportedType'
    );
    expect(validateImageFile({ type: '', size: 10 })).toBe('unsupportedType');
    expect(validateImageFile({ type: 'image/gif', size: 0 })).toBe('empty');
    expect(
      validateImageFile({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 })
    ).toBe('tooLarge');
  });
});
