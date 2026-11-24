/**
 * Test support: deterministic random notes built from Markdown fragments that
 * stress block boundaries (markers, fences, tables, quotes, blank lines,
 * CRLF), for property tests of the segmenter and the block serializer.
 */

export type Random = () => number;

/** Seeded PRNG (mulberry32): the same seed always yields the same notes. */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const LINES: ReadonlyArray<string> = [
  '',
  '',
  '',
  '   ',
  '\t',
  'Plain text',
  'Text with *em* and **strong** and ==mark== and ++under++',
  '# Heading',
  '## Heading ##',
  '===',
  '---',
  '***',
  '- item',
  '* item',
  '+ item',
  '1. item',
  '2) item',
  '- [ ] task',
  '- [x] done',
  '  - nested',
  '    deeper or indented code',
  '> quote',
  '> [!callout blue lightbulb]',
  '> > nested quote',
  '```',
  '```js',
  '~~~',
  '````',
  '| a | b |',
  '| --- | :-: |',
  '| 1 | 2 \\| 3 |',
  '[TOC]',
  '![img|300](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)',
  '[[Wiki link|alias]]',
  '[ref]: https://example.com',
  '<div>',
  '</div>',
  '<!-- comment -->',
  'Trailing spaces  ',
  'Backslash break\\',
  'Emoji 😀 and CJK 日本',
  ' no-break space line'
];

function pick<T>(random: Random, items: ReadonlyArray<T>): T {
  return items[Math.floor(random() * items.length)];
}

/** A random note of 0–24 lines, mostly LF, sometimes CRLF or mixed. */
export function randomMarkdown(random: Random): string {
  const count = Math.floor(random() * 25);
  const lines = Array.from({ length: count }, () => pick(random, LINES));
  const breakStyle = random();
  const lineBreak = (): string =>
    breakStyle < 0.7
      ? '\n'
      : breakStyle < 0.85
        ? '\r\n'
        : pick(random, ['\n', '\r\n']);
  let source = '';
  lines.forEach((line, index) => {
    source += line;
    if (index < lines.length - 1 || random() < 0.6) {
      source += lineBreak();
    }
  });
  return source;
}
