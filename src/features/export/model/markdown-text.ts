/** Small pure helpers for turning Markdown source text into PDF text. */

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
  plusmn: '±',
  times: '×',
  divide: '÷',
  middot: '·',
  bull: '•',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  sect: '§',
  para: '¶'
};

/** Largest valid Unicode code point. */
const MAX_CODE_POINT = 0x10ffff;

/**
 * Decodes one HTML entity (`&amp;`, `&#169;`, `&#xA9;`). Unknown or invalid
 * entities are returned as written.
 */
export function decodeHtmlEntity(entity: string): string {
  const numeric = /^&#(x[0-9a-f]{1,6}|[0-9]{1,7});$/i.exec(entity);
  if (numeric) {
    const value = numeric[1];
    const codePoint = /^x/i.test(value)
      ? Number.parseInt(value.slice(1), 16)
      : Number.parseInt(value, 10);
    return codePoint > 0 && codePoint <= MAX_CODE_POINT
      ? String.fromCodePoint(codePoint)
      : entity;
  }
  const named = /^&([a-z]+);$/i.exec(entity);
  return (named && NAMED_ENTITIES[named[1]]) ?? entity;
}

const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/;

/**
 * The target of a clickable PDF link, or `null` when the URL should stay
 * plain text: only `http`, `https` and `mailto` links are clickable (never
 * `javascript:`, `file:` or the app's own `notacion-image:` scheme). Bare
 * `www.` hosts get `https://`, bare emails `mailto:`.
 */
export function toLinkHref(raw: string): string | null {
  const url = raw.trim();
  if (/^https?:\/\/[^\s]+$/i.test(url) || /^mailto:[^\s]+$/i.test(url)) {
    return url;
  }
  if (/^www\.[^\s]+$/i.test(url)) {
    return `https://${url}`;
  }
  if (EMAIL.test(url)) {
    return `mailto:${url}`;
  }
  return null;
}
