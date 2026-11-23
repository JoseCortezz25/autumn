import { describe, expect, it } from 'vitest';
import { decodeHtmlEntity, toLinkHref } from './markdown-text';

describe('decodeHtmlEntity', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeHtmlEntity('&amp;')).toBe('&');
    expect(decodeHtmlEntity('&copy;')).toBe('©');
    expect(decodeHtmlEntity('&#169;')).toBe('©');
    expect(decodeHtmlEntity('&#xA9;')).toBe('©');
    expect(decodeHtmlEntity('&nbsp;')).toBe(' ');
  });

  it('keeps unknown or invalid entities as written', () => {
    expect(decodeHtmlEntity('&unknown;')).toBe('&unknown;');
    expect(decodeHtmlEntity('&#0;')).toBe('&#0;');
    expect(decodeHtmlEntity('&#x110000;')).toBe('&#x110000;');
  });
});

describe('toLinkHref', () => {
  it('keeps web and mail links', () => {
    expect(toLinkHref('https://example.com/a?b=1')).toBe(
      'https://example.com/a?b=1'
    );
    expect(toLinkHref('HTTP://example.com')).toBe('HTTP://example.com');
    expect(toLinkHref('mailto:me@mail.test')).toBe('mailto:me@mail.test');
  });

  it('completes bare hosts and emails', () => {
    expect(toLinkHref('www.example.com')).toBe('https://www.example.com');
    expect(toLinkHref('me@mail.test')).toBe('mailto:me@mail.test');
  });

  it('never links other schemes or relative targets', () => {
    expect(toLinkHref('javascript:alert(1)')).toBeNull();
    expect(toLinkHref('file:///etc/passwd')).toBeNull();
    expect(
      toLinkHref('notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f')
    ).toBeNull();
    expect(toLinkHref('#section')).toBeNull();
    expect(toLinkHref('notes/plan.md')).toBeNull();
  });
});
