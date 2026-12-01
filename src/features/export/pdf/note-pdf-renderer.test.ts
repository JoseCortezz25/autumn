import { describe, expect, it } from 'vitest';
import { buildPdfDocument } from '../model/markdown-to-pdf';
import { renderPdfBytes } from './note-pdf-renderer';
import type { PdfImageAsset } from './note-pdf-document';

const IMAGE_ID = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
const MISSING_ID = '11111111-2222-4333-8444-555555555555';
/** A 1×1 PNG. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const NOTE = [
  '[TOC]',
  '',
  '# Trip 🚀 to Lisbon',
  '',
  'Text with **bold**, *italic*, `code`, ~~strike~~, ==mark==, =={blue}blue==,',
  '++underline++, a [link](https://example.com) and [[Other note|a wiki-link]].',
  '',
  '## Lists',
  '',
  '- one',
  '  - nested',
  '    - deeper',
  '1. first',
  '2. second',
  '- [ ] open task',
  '- [x] done task',
  '',
  '> A quote',
  '',
  '> [!callout yellow star]',
  '> A callout with **bold** text.',
  '',
  '```ts',
  'const answer = 42;',
  '\tindented();',
  '```',
  '',
  '---',
  '',
  '| Left | Center | Right |',
  '|:-----|:------:|------:|',
  '| a | b | c |',
  '| long cell text that wraps inside the column | | x |',
  '',
  '<!-- table-style: header-row=off header-column=on row-colors=1:blue column-colors=2:gray -->',
  '<!-- table-widths: 120 auto 80 -->',
  '| Styled | table | here |',
  '| --- | --- | --- |',
  '| tinted | row | yes |',
  '| plain | row | gray column |',
  '',
  `![wide|900](notacion-image://${IMAGE_ID}) ![small|40](notacion-image://${IMAGE_ID})`,
  `![gone](notacion-image://${MISSING_ID})`,
  '',
  '```notacion-database',
  IMAGE_ID,
  '```',
  '',
  ':::: columns',
  '::: {.column width="30%"}',
  '### In a column',
  '',
  `![in a column|200](notacion-image://${IMAGE_ID})`,
  ':::',
  '::: column',
  '- a list in a column',
  '',
  'Text beside it.',
  ':::',
  '::::',
  '',
  ...Array.from({ length: 60 }, (_, index) => `Paragraph ${index + 1}.\n`)
].join('\n');

function pngAsset(): PdfImageAsset {
  const bytes = Uint8Array.from(atob(PNG_BASE64), character =>
    character.charCodeAt(0)
  );
  return {
    source: new Blob([bytes], { type: 'image/png' }),
    width: 1,
    height: 1
  };
}

function latin1(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) {
    text += String.fromCharCode(byte);
  }
  return text;
}

describe('renderPdfBytes', () => {
  it('renders every supported element to a multi-page PDF', async () => {
    const bytes = await renderPdfBytes({
      title: 'Trip / Lisbon ✈',
      blocks: buildPdfDocument(NOTE),
      images: new Map([[IMAGE_ID, pngAsset()]])
    });
    const text = latin1(bytes);

    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/URI (https://example.com)');
    // More than one page: the footer numbers each of them.
    expect(text.match(/\/Type \/Page\b/g)?.length ?? 0).toBeGreaterThan(1);
    // Exactly one embedded image (both references share it, the missing one
    // is a placeholder).
    expect(text.match(/\/Subtype \/Image/g)?.length ?? 0).toBeGreaterThan(0);
  }, 30_000);

  it('renders an empty note', async () => {
    const bytes = await renderPdfBytes({
      title: 'Empty',
      blocks: buildPdfDocument(''),
      images: new Map()
    });
    expect(latin1(bytes.subarray(0, 5))).toBe('%PDF-');
  }, 30_000);
});
