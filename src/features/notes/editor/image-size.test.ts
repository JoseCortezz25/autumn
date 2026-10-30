import { describe, expect, it } from 'vitest';
import {
  MIN_IMAGE_WIDTH,
  activeImageSizeChoice,
  clampImageWidth,
  dragImageWidth,
  formatImageSize,
  imageResizeChange,
  parseImageAlt,
  presetImageWidth
} from './image-size';

const SRC = 'notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';

function apply(text: string, from: number, to: number, insert: string) {
  return text.slice(0, from) + insert + text.slice(to);
}

describe('parseImageAlt', () => {
  it('keeps a plain alt as is', () => {
    expect(parseImageAlt('a cat')).toEqual({
      text: 'a cat',
      width: null,
      sizeFrom: 5
    });
  });

  it('reads the width and strips it from the alt text', () => {
    expect(parseImageAlt('a cat|300')).toEqual({
      text: 'a cat',
      width: 300,
      sizeFrom: 5
    });
    expect(parseImageAlt('|120')).toEqual({
      text: '',
      width: 120,
      sizeFrom: 0
    });
  });

  it('accepts WxH but only uses the width', () => {
    expect(parseImageAlt('cat|300x200')).toMatchObject({
      text: 'cat',
      width: 300
    });
    expect(parseImageAlt('cat | 300 X 200 ')).toMatchObject({
      text: 'cat',
      width: 300,
      sizeFrom: 4
    });
  });

  it('ignores pipes that are not a size', () => {
    expect(parseImageAlt('a|b')).toMatchObject({ text: 'a|b', width: null });
    expect(parseImageAlt('cat|0')).toMatchObject({
      text: 'cat|0',
      width: null
    });
    expect(parseImageAlt('cat|300px')).toMatchObject({ width: null });
  });
});

describe('formatImageSize', () => {
  it('formats a rounded width, or nothing for the natural size', () => {
    expect(formatImageSize(300.6)).toBe('|301');
    expect(formatImageSize(null)).toBe('');
  });
});

describe('clampImageWidth', () => {
  it('keeps the width between the minimum and the column', () => {
    expect(clampImageWidth(20, 600)).toBe(MIN_IMAGE_WIDTH);
    expect(clampImageWidth(420.4, 600)).toBe(420);
    expect(clampImageWidth(900, 600)).toBe(600);
  });

  it('lets a column narrower than the minimum win', () => {
    expect(clampImageWidth(200, 60)).toBe(60);
  });
});

describe('imageResizeChange', () => {
  it('adds the size to an alt without one', () => {
    const line = `![cat](${SRC})`;
    const change = imageResizeChange(line, 10, SRC, 300);
    expect(change).toEqual({ from: 15, to: 15, insert: '|300' });
    expect(
      apply(line, change!.from - 10, change!.to - 10, change!.insert)
    ).toBe(`![cat|300](${SRC})`);
  });

  it('rewrites only the size part of the alt', () => {
    const line = `  - ![a cat|300x200](${SRC})`;
    const change = imageResizeChange(line, 0, SRC, 420)!;
    expect(apply(line, change.from, change.to, change.insert)).toBe(
      `  - ![a cat|420](${SRC})`
    );
  });

  it('removes the size when reset', () => {
    const line = `![cat|300](${SRC} "title")`;
    const change = imageResizeChange(line, 0, SRC, null)!;
    expect(apply(line, change.from, change.to, change.insert)).toBe(
      `![cat](${SRC} "title")`
    );
  });

  it('returns null when nothing changes or the image is missing', () => {
    expect(imageResizeChange(`![cat|300](${SRC})`, 0, SRC, 300)).toBeNull();
    expect(imageResizeChange(`![cat](${SRC})`, 0, SRC, null)).toBeNull();
    expect(imageResizeChange('no image', 0, SRC, 300)).toBeNull();
  });

  it('picks the image with that src closest to the widget', () => {
    const other = 'notacion-image://00000000-0000-4000-8000-000000000000';
    const line = `![a](${other}) ![b](${SRC}) ![c](${SRC})`;
    const third = line.lastIndexOf('![c]');
    const change = imageResizeChange(line, 0, SRC, 200, third)!;
    expect(apply(line, change.from, change.to, change.insert)).toBe(
      `![a](${other}) ![b](${SRC}) ![c|200](${SRC})`
    );
  });
});

describe('presetImageWidth', () => {
  it('takes a share of the column, rounded', () => {
    expect(presetImageWidth('small', 720)).toBe(180);
    expect(presetImageWidth('medium', 720)).toBe(360);
    expect(presetImageWidth('large', 721)).toBe(541);
    expect(presetImageWidth('full', 720.6)).toBe(720);
  });

  it('never goes under the minimum width', () => {
    expect(presetImageWidth('small', 200)).toBe(MIN_IMAGE_WIDTH);
  });

  it('never overflows a column narrower than the minimum', () => {
    expect(presetImageWidth('small', 60)).toBe(60);
  });
});

describe('activeImageSizeChoice', () => {
  it('is original for the natural size', () => {
    expect(activeImageSizeChoice(null, 720)).toBe('original');
  });

  it('matches a preset within the tolerance', () => {
    expect(activeImageSizeChoice(360, 720)).toBe('medium');
    expect(activeImageSizeChoice(363, 720)).toBe('medium');
    expect(activeImageSizeChoice(176, 720)).toBe('small');
  });

  it('is null for a custom width', () => {
    expect(activeImageSizeChoice(300, 720)).toBeNull();
    expect(activeImageSizeChoice(365, 720)).toBeNull();
  });

  it('counts a width wider than the column as full', () => {
    expect(activeImageSizeChoice(2000, 720)).toBe('full');
    expect(activeImageSizeChoice(717, 720)).toBe('full');
  });

  it('prefers the first preset when narrow columns make them equal', () => {
    expect(activeImageSizeChoice(MIN_IMAGE_WIDTH, 200)).toBe('small');
  });
});

describe('dragImageWidth', () => {
  it('follows the pointer on the right edge', () => {
    expect(dragImageWidth('right', 300, 50, 720)).toBe(350);
    expect(dragImageWidth('right', 300, -50, 720)).toBe(250);
  });

  it('mirrors the pointer on the left edge', () => {
    expect(dragImageWidth('left', 300, -50, 720)).toBe(350);
    expect(dragImageWidth('left', 300, 50, 720)).toBe(250);
  });

  it('clamps to the minimum and the column', () => {
    expect(dragImageWidth('right', 300, -1000, 720)).toBe(MIN_IMAGE_WIDTH);
    expect(dragImageWidth('left', 300, -1000, 720)).toBe(720);
  });
});
