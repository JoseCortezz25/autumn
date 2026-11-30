import { describe, expect, it } from 'vitest';
import { insertAtSelection } from './text-insertion';

describe('insertAtSelection', () => {
  it('inserts at the caret and replaces a selection', () => {
    expect(insertAtSelection('abc', 1, 1, 'X')).toEqual({
      value: 'aXbc',
      cursor: 2
    });
    expect(insertAtSelection('abcdef', 1, 4, 'X')).toEqual({
      value: 'aXef',
      cursor: 2
    });
  });

  it('clamps out-of-range positions', () => {
    expect(insertAtSelection('ab', 10, 20, 'X').value).toBe('abX');
  });
});

describe('insertAtSelection as a block (inserted images)', () => {
  const image = '![](x)';

  it('splits a paragraph around the block, with a blank line on each side', () => {
    expect(insertAtSelection('para', 2, 2, image, true)).toEqual({
      value: 'pa\n\n![](x)\n\nra',
      // Right after the image line, before the blank line.
      cursor: 'pa\n\n![](x)\n'.length
    });
    expect(insertAtSelection('a selected b', 2, 10, image, true).value).toBe(
      'a \n\n![](x)\n\n b'
    );
  });

  it('adds only the missing line breaks', () => {
    // After a paragraph that ends at the caret, at the end of the note.
    expect(insertAtSelection('para', 4, 4, image, true)).toEqual({
      value: 'para\n\n![](x)\n',
      cursor: 13
    });
    expect(insertAtSelection('para\n', 5, 5, image, true).value).toBe(
      'para\n\n![](x)\n'
    );
    // On a blank line between paragraphs.
    expect(insertAtSelection('a\n\nb', 2, 2, image, true)).toEqual({
      value: 'a\n\n![](x)\n\nb',
      cursor: 10
    });
    // Already separated on both sides.
    expect(insertAtSelection('a\n\n\n\nb', 3, 3, image, true).value).toBe(
      'a\n\n![](x)\n\nb'
    );
    // Lines of spaces count as blank lines.
    expect(insertAtSelection('a\n  \n\n \nb', 5, 5, image, true).value).toBe(
      'a\n  \n![](x)\n \nb'
    );
  });

  it('never leaves the block above a `---` or `===` line (setext heading)', () => {
    // A caret on the spacer line right above a thematic break.
    expect(
      insertAtSelection('https://a.b/page\n\n\n---\n', 18, 18, image, true)
        .value
    ).toBe('https://a.b/page\n\n![](x)\n\n---\n');
    expect(insertAtSelection('a\n\n===\n', 3, 3, image, true).value).toBe(
      'a\n\n![](x)\n\n===\n'
    );
  });

  it('never continues a list item or a quote above', () => {
    expect(insertAtSelection('- item', 6, 6, image, true).value).toBe(
      '- item\n\n![](x)\n'
    );
    expect(insertAtSelection('> quote\n', 8, 8, image, true).value).toBe(
      '> quote\n\n![](x)\n'
    );
  });

  it('adds no blank line at the start or the end of the note', () => {
    expect(insertAtSelection('', 0, 0, image, true)).toEqual({
      value: '![](x)\n',
      cursor: 7
    });
    expect(insertAtSelection('\n', 0, 0, image, true).value).toBe('![](x)\n');
    expect(insertAtSelection('text', 0, 0, image, true)).toEqual({
      value: '![](x)\n\ntext',
      cursor: 7
    });
  });

  it('keeps several images one per line in the same paragraph', () => {
    const images = '![](x)\n![](y)';
    expect(insertAtSelection('a\nb', 1, 1, images, true)).toEqual({
      value: 'a\n\n![](x)\n![](y)\n\nb',
      // After the last image's line.
      cursor: 'a\n\n![](x)\n![](y)\n'.length
    });
  });
});
