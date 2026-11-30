import { describe, expect, it } from 'vitest';
import {
  chipTargetOf,
  deriveLinkName,
  previewKeyOf,
  readableSite
} from './link-chip';

describe('chipTargetOf', () => {
  it('accepts http(s) and www. links, adding https:// to www.', () => {
    expect(chipTargetOf('https://example.com/a?b=1#c')).toBe(
      'https://example.com/a?b=1#c'
    );
    expect(chipTargetOf('HTTP://Example.com')).toBe('http://example.com/');
    expect(chipTargetOf('www.example.org/x')).toBe('https://www.example.org/x');
  });

  it('rejects other schemes, emails and unparsable text', () => {
    expect(chipTargetOf('mailto:a@b.c')).toBeNull();
    expect(chipTargetOf('a@b.c')).toBeNull();
    expect(chipTargetOf('xmpp:a@b.c')).toBeNull();
    expect(chipTargetOf('ftp://example.com')).toBeNull();
    expect(chipTargetOf('https://')).toBeNull();
    expect(chipTargetOf('javascript:alert(1)')).toBeNull();
  });

  it('keys previews without the fragment', () => {
    expect(previewKeyOf('https://a.b/c#d')).toBe('https://a.b/c');
    expect(previewKeyOf('https://a.b/c')).toBe('https://a.b/c');
  });
});

describe('readableSite', () => {
  it('drops www. and keeps the registrable domain', () => {
    expect(readableSite('www.example.com')).toBe('example.com');
    expect(readableSite('contoso.sharepoint.com')).toBe('sharepoint.com');
    expect(readableSite('en.wikipedia.org')).toBe('wikipedia.org');
    expect(readableSite('news.bbc.co.uk')).toBe('bbc.co.uk');
    expect(readableSite('www.gob.mx')).toBe('gob.mx');
    expect(readableSite('tramites.gob.mx')).toBe('tramites.gob.mx');
    expect(readableSite('www2.example.com.')).toBe('example.com');
  });

  it('keeps addresses and single labels', () => {
    expect(readableSite('93.184.216.34')).toBe('93.184.216.34');
    expect(readableSite('[2606:4700::1111]')).toBe('[2606:4700::1111]');
    expect(readableSite('intranet')).toBe('intranet');
  });
});

describe('deriveLinkName', () => {
  it('reads a SharePoint folder from the query path', () => {
    const url =
      'https://contoso.sharepoint.com/sites/Team/Shared%20Documents/Forms/AllItems.aspx' +
      '?id=%2Fsites%2FTeam%2FShared%20Documents%2F01_GENERAL%20INFO' +
      '&viewid=3f2b8c1e%2D9a4d%2D4c2b%2D8e1f%2D0a1b2c3d4e5f';
    expect(deriveLinkName(url)).toEqual({
      site: 'sharepoint.com',
      detail: '01_GENERAL INFO'
    });
  });

  it('uses the last meaningful, decoded path segment', () => {
    expect(
      deriveLinkName('https://example.com/docs/Getting%20Started')
    ).toEqual({ site: 'example.com', detail: 'Getting Started' });
    expect(deriveLinkName('https://example.com/blog/about.html')).toEqual({
      site: 'example.com',
      detail: 'about'
    });
    expect(deriveLinkName('https://example.com/reports/q3.pdf')).toEqual({
      site: 'example.com',
      detail: 'q3.pdf'
    });
    expect(deriveLinkName('https://example.com/a/b/c/')).toEqual({
      site: 'example.com',
      detail: null
    });
  });

  it('skips generic page names, opaque ids and one-letter segments', () => {
    expect(
      deriveLinkName(
        'https://docs.google.com/document/d/1AbCdEfGh2IjKlMn3OpQrStU4vWxYz/edit?usp=sharing'
      )
    ).toEqual({ site: 'google.com', detail: 'document' });
    expect(deriveLinkName('https://site.example/team/index.php')).toEqual({
      site: 'site.example',
      detail: 'team'
    });
    expect(
      deriveLinkName(
        'https://app.example/projects/0f8fad5b-d9cb-469f-a165-70867728950e'
      )
    ).toEqual({ site: 'app.example', detail: 'projects' });
    expect(deriveLinkName('https://www.example.com/')).toEqual({
      site: 'example.com',
      detail: null
    });
  });

  it('keeps the segment before a number', () => {
    expect(
      deriveLinkName('https://github.com/acme/widgets/issues/123')
    ).toEqual({ site: 'github.com', detail: 'issues/123' });
  });

  it('keeps readable slugs and caps long details', () => {
    expect(
      deriveLinkName('https://blog.example.com/2024/my-first-long-post-title')
    ).toEqual({ site: 'example.com', detail: 'my-first-long-post-title' });
    const long = 'word-'.repeat(30);
    const detail = deriveLinkName(`https://a.example/${long}x`).detail ?? '';
    expect([...detail].length).toBe(80);
    expect(detail.endsWith('…')).toBe(true);
  });

  it('survives malformed escapes and unparsable input', () => {
    expect(deriveLinkName('https://example.com/100%25%zz')).toEqual({
      site: 'example.com',
      detail: '100%25%zz'
    });
    expect(deriveLinkName('not a url')).toEqual({
      site: 'not a url',
      detail: null
    });
  });
});
