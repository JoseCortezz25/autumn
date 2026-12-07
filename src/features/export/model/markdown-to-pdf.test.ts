import { describe, expect, it } from 'vitest';
import { buildPdfDocument, collectPdfImageIds } from './markdown-to-pdf';
import { PLAIN_TEXT_STYLE } from './pdf-document';
import type { PdfBlock, PdfInline, PdfTextStyle } from './pdf-document';
import vectorsJson from '../../../../docs/contracts/meeting-marker-vectors.json';

const IMAGE_A = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
const IMAGE_B = '11111111-2222-4333-8444-555555555555';

/** Compact view of a run: `text` plus its non-default style flags. */
function describeInline(inline: PdfInline): string {
  if (inline.kind === 'break') {
    return '<br>';
  }
  const flags: string[] = [];
  const style: PdfTextStyle = inline.style;
  if (style.isBold) flags.push('b');
  if (style.isItalic) flags.push('i');
  if (style.isCode) flags.push('code');
  if (style.isStrike) flags.push('s');
  if (style.isUnderline) flags.push('u');
  if (style.highlight) flags.push(`hl:${style.highlight}`);
  if (style.textColor) flags.push(`fg:${style.textColor}`);
  if (style.href) flags.push(`href:${style.href}`);
  if (style.isWikilink) flags.push('wiki');
  return flags.length > 0 ? `${inline.text}{${flags.join(',')}}` : inline.text;
}

function runsOf(content: PdfInline[]): string[] {
  return content.map(describeInline);
}

function single(markdown: string): PdfBlock {
  const blocks = buildPdfDocument(markdown);
  expect(blocks).toHaveLength(1);
  return blocks[0];
}

function paragraphOf(markdown: string): string[] {
  const block = single(markdown);
  if (block.kind !== 'paragraph') {
    throw new Error(`expected a paragraph, got ${block.kind}`);
  }
  return runsOf(block.content);
}

describe('buildPdfDocument — headings and paragraphs', () => {
  it('builds ATX and Setext headings with their level', () => {
    const blocks = buildPdfDocument(
      '# One **bold**\n\nTwo\n---\n\n###### Six ##'
    );
    expect(blocks.map(block => block.kind)).toEqual([
      'heading',
      'heading',
      'heading'
    ]);
    const [one, two, six] = blocks;
    expect(one).toMatchObject({ level: 1, anchor: 'heading-0' });
    expect(one.kind === 'heading' && runsOf(one.content)).toEqual([
      'One ',
      'bold{b}'
    ]);
    expect(two).toMatchObject({ level: 2, anchor: null });
    expect(six.kind === 'heading' && runsOf(six.content)).toEqual(['Six']);
  });

  it('joins soft-wrapped lines and collapses whitespace', () => {
    expect(paragraphOf('first   line\n   second line  ')).toEqual([
      'first line second line'
    ]);
  });

  it('keeps hard line breaks', () => {
    expect(paragraphOf('one\\\ntwo  \nthree')).toEqual([
      'one',
      '<br>',
      'two',
      '<br>',
      'three'
    ]);
  });

  it('decodes escapes and entities and keeps raw HTML as text', () => {
    expect(paragraphOf('\\*not em\\* &amp; &copy; &#169; <b>x</b>')).toEqual([
      '*not em* & © © <b>x</b>'
    ]);
  });
});

describe('buildPdfDocument — inline formatting', () => {
  it('maps bold, italic, code, strikethrough and underline', () => {
    expect(
      paragraphOf('**b** *i* `c  d` ~~s~~ ++u++ ***bi*** **`bc`**')
    ).toEqual([
      'b{b}',
      ' ',
      'i{i}',
      ' ',
      'c  d{code}',
      ' ',
      's{s}',
      ' ',
      'u{u}',
      ' ',
      'bi{b,i}',
      ' ',
      'bc{b,code}'
    ]);
  });

  it('maps highlights with their color', () => {
    expect(paragraphOf('==yellow== =={green}green== =={nope}x==')).toEqual([
      'yellow{hl:yellow}',
      ' ',
      'green{hl:green}',
      ' ',
      '{nope}x{hl:yellow}'
    ]);
  });

  it('maps text colors, leaving unknown names uncolored', () => {
    expect(
      paragraphOf(
        '=={red:text}budget line== =={nope:text}x== =={blue:text}**b**=='
      )
    ).toEqual(['budget line{fg:red}', ' x ', 'b{b,fg:blue}']);
  });

  it('styles a soft line break like the text around it', () => {
    expect(paragraphOf('==one\ntwo== [link](https://x.test)\nnext')).toEqual([
      'one two{hl:yellow}',
      ' ',
      'link{href:https://x.test}',
      ' next'
    ]);
  });

  it('keeps operators that only look like underline or highlight', () => {
    expect(paragraphOf('C++ and D++, a == b')).toEqual(['C++ and D++, a == b']);
  });

  it('turns links, autolinks and bare URLs into clickable links', () => {
    expect(
      paragraphOf(
        '[the **site**](https://example.com) <https://auto.test> www.bare.test me@mail.test'
      )
    ).toEqual([
      'the {href:https://example.com}',
      'site{b,href:https://example.com}',
      ' ',
      'https://auto.test{href:https://auto.test}',
      ' ',
      'www.bare.test{href:https://www.bare.test}',
      ' ',
      'me@mail.test{href:mailto:me@mail.test}'
    ]);
  });

  it('never links unsafe or app-internal schemes', () => {
    expect(
      paragraphOf('[x](javascript:alert(1)) [y](autumn-image://abc)')
    ).toEqual(['x y']);
  });

  it('renders wiki-links as styled text with their alias', () => {
    expect(
      paragraphOf('See [[Plan]] and [[Trip|the trip]] or **[[Bold]]**')
    ).toEqual([
      'See ',
      'Plan{wiki}',
      ' and ',
      'the trip{wiki}',
      ' or ',
      'Bold{b,wiki}'
    ]);
  });

  it('leaves wiki-link syntax inside code alone', () => {
    expect(paragraphOf('`[[Plan]]`')).toEqual(['[[Plan]]{code}']);
  });

  it('keeps brackets without a link target as text', () => {
    expect(paragraphOf('a [note] here')).toEqual(['a [note] here']);
  });
});

describe('buildPdfDocument — lists', () => {
  it('builds nested ordered and unordered lists', () => {
    const block = single('3. three\n4. four\n   - inner\n     - deeper');
    expect(block).toMatchObject({ kind: 'list', isOrdered: true, start: 3 });
    if (block.kind !== 'list') {
      return;
    }
    expect(block.items).toHaveLength(2);
    const nested = block.items[1].blocks[1];
    expect(nested).toMatchObject({ kind: 'list', isOrdered: false });
    if (nested.kind !== 'list') {
      return;
    }
    expect(nested.items[0].blocks[1]).toMatchObject({
      kind: 'list',
      isOrdered: false
    });
  });

  it('marks task items as open or done', () => {
    const block = single('- [ ] todo\n- [x] done **now**\n- plain');
    if (block.kind !== 'list') {
      throw new Error('expected a list');
    }
    expect(block.items.map(item => item.taskState)).toEqual([
      'open',
      'done',
      null
    ]);
    const done = block.items[1].blocks[0];
    expect(done.kind === 'paragraph' && runsOf(done.content)).toEqual([
      'done ',
      'now{b}'
    ]);
  });
});

describe('buildPdfDocument — quotes, callouts, code and rules', () => {
  it('builds blockquotes from their inner blocks', () => {
    const block = single('> quoted\n> text\n>\n> - item');
    expect(block).toMatchObject({ kind: 'quote' });
    if (block.kind !== 'quote') {
      return;
    }
    expect(block.blocks.map(inner => inner.kind)).toEqual([
      'paragraph',
      'list'
    ]);
    const first = block.blocks[0];
    expect(first.kind === 'paragraph' && runsOf(first.content)).toEqual([
      'quoted text'
    ]);
  });

  it('builds callouts with their color and body, without the marker', () => {
    const block = single(
      '> [!callout blue lightbulb]\n> Body **bold**\n>\n> ## Inside'
    );
    expect(block).toMatchObject({ kind: 'callout', color: 'blue' });
    if (block.kind !== 'callout') {
      return;
    }
    expect(block.blocks.map(inner => inner.kind)).toEqual([
      'paragraph',
      'heading'
    ]);
    const body = block.blocks[0];
    expect(body.kind === 'paragraph' && runsOf(body.content)).toEqual([
      'Body ',
      'bold{b}'
    ]);
    expect(buildPdfDocument('> [!callout]')).toEqual([
      { kind: 'callout', color: 'gray', blocks: [] }
    ]);
  });

  it('keeps fenced code verbatim, including inside containers', () => {
    expect(single('```ts title="x"\nconst a = 1;\n\n  b();\n```')).toEqual({
      kind: 'code',
      language: 'ts',
      text: 'const a = 1;\n\n  b();'
    });
    const quoted = single('> ```js\n> one\n>\n>   two\n> ```');
    expect(quoted).toMatchObject({
      kind: 'quote',
      blocks: [{ kind: 'code', language: 'js', text: 'one\n\n  two' }]
    });
    const listed = single(
      '- item\n\n  ```py\n  def f():\n      return 1\n  ```'
    );
    expect(listed.kind === 'list' && listed.items[0].blocks[1]).toEqual({
      kind: 'code',
      language: 'py',
      text: 'def f():\n    return 1'
    });
    expect(single('    indented\n      more')).toEqual({
      kind: 'code',
      language: '',
      text: 'indented\n  more'
    });
  });

  it('renders an embedded database as a placeholder block', () => {
    expect(
      buildPdfDocument(
        '```autumn-database\n3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f\n```'
      )
    ).toEqual([{ kind: 'database' }]);
  });

  it('renders a meeting marker line as a placeholder block', () => {
    expect(
      buildPdfDocument('<!-- meeting: 0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f -->')
    ).toEqual([{ kind: 'meeting' }]);
  });

  it('keeps an indented meeting marker as literal text', () => {
    expect(
      buildPdfDocument(
        '  <!-- meeting: 0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f -->'
      )
    ).not.toContainEqual({ kind: 'meeting' });
  });

  it('builds horizontal rules', () => {
    expect(buildPdfDocument('a\n\n---\n\n***')).toEqual([
      {
        kind: 'paragraph',
        content: [{ kind: 'text', text: 'a', style: PLAIN_TEXT_STYLE }]
      },
      { kind: 'rule' },
      { kind: 'rule' }
    ]);
  });

  it('keeps raw HTML blocks as literal text', () => {
    expect(paragraphOf('<div>\n<b>x</b>\n</div>')).toEqual([
      '<div>',
      '<br>',
      '<b>x</b>',
      '<br>',
      '</div>'
    ]);
  });
});

describe('buildPdfDocument — tables', () => {
  it('builds GFM tables with alignment, inline formatting and empty cells', () => {
    const block = single(
      '| Name | **Qty** | Note |\n|:-----|:---:|---:|\n| a | | [[Plan]] |\n| `c` | 2 |'
    );
    if (block.kind !== 'table') {
      throw new Error('expected a table');
    }
    expect(block.alignments).toEqual(['left', 'center', 'right']);
    expect(block.header.map(runsOf)).toEqual([['Name'], ['Qty{b}'], ['Note']]);
    expect(block.rows.map(row => row.map(runsOf))).toEqual([
      [['a'], [], ['Plan{wiki}']],
      [['c{code}'], ['2'], []]
    ]);
  });

  it('keeps escaped pipes inside cells', () => {
    const block = single('| a |\n|---|\n| x \\| y |');
    expect(
      block.kind === 'table' && block.rows.map(r => r.map(runsOf))
    ).toEqual([[['x | y']]]);
  });

  it('shows the alt text of an image inside a cell', () => {
    const block = single(
      `| a |\n|---|\n| ![logo](autumn-image://${IMAGE_A}) |`
    );
    expect(
      block.kind === 'table' && block.rows.map(r => r.map(runsOf))
    ).toEqual([[['logo']]]);
  });

  it('never shows a widths comment; its table takes the widths as weights', () => {
    const block = single(
      '<!-- table-widths: 100 auto 300 9 -->\n| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |'
    );
    expect(block.kind === 'table' && block.columnWeights).toEqual([
      100, 200, 300
    ]);
    const quoted = single(
      '> <!-- table-widths: 80 -->\n> | a |\n> |---|\n> | 1 |'
    );
    expect(
      quoted.kind === 'quote' && quoted.blocks.map(inner => inner.kind)
    ).toEqual(['table']);
  });

  it('shows other comments and a widths comment away from a table as text', () => {
    const blocks = buildPdfDocument(
      '<!-- table-widths: 80 -->\n\n| a |\n|---|\n\n<!-- note -->\n| b |\n|---|'
    );
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'table',
      'paragraph',
      'table'
    ]);
    expect(blocks[1].kind === 'table' && blocks[1].columnWeights).toBe(
      undefined
    );
  });

  it('never shows a style comment; its table takes the headers and tints', () => {
    const block = single(
      '<!-- table-style: header-row=off header-column=on row-colors=1:blue,7:red column-colors=0:gray,2:teal -->\n| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |'
    );
    expect(block.kind === 'table' && block.style).toEqual({
      headerRow: false,
      headerColumn: true,
      // Row 1 is blue (over the gray and teal columns); the index past the
      // table is ignored.
      cellTints: [
        ['gray', null, 'teal'],
        ['blue', 'blue', 'blue'],
        ['gray', null, 'teal']
      ]
    });
  });

  it('reads both comments above a table, in either order', () => {
    for (const comments of [
      '<!-- table-widths: 100 300 -->\n<!-- table-style: header-column=on -->',
      '<!-- table-style: header-column=on -->\n<!-- table-widths: 100 300 -->'
    ]) {
      const blocks = buildPdfDocument(
        `${comments}\n| a | b |\n|---|---|\n| 1 | 2 |`
      );
      expect(blocks.map(block => block.kind)).toEqual(['table']);
      const [table] = blocks;
      expect(table.kind === 'table' && table.columnWeights).toEqual([100, 300]);
      expect(table.kind === 'table' && table.style?.headerColumn).toBe(true);
    }
  });

  it('shows an invalid style comment, or one away from a table, as text', () => {
    const blocks = buildPdfDocument(
      '<!-- table-style: zebra=on -->\n| a |\n|---|\n\n<!-- table-style: header-column=on -->\n\n| b |\n|---|'
    );
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'table',
      'paragraph',
      'table'
    ]);
    expect(blocks[1].kind === 'table' && blocks[1].style).toBe(undefined);
    // Two style comments: only the one right above the table is its own.
    const twice = buildPdfDocument(
      '<!-- table-style: header-row=off -->\n<!-- table-style: header-column=on -->\n| a |\n|---|'
    );
    expect(twice.map(block => block.kind)).toEqual(['paragraph', 'table']);
    expect(twice[1].kind === 'table' && twice[1].style?.headerRow).toBe(true);
  });
});

describe('buildPdfDocument — table of contents', () => {
  it('lists the ATX headings with outline numbers and anchors', () => {
    const blocks = buildPdfDocument(
      '[TOC]\n\n# Intro\n\n## Part *one*\n\n```\n# not a heading\n```\n\nSetext\n===\n\n## [[Linked|Two]]'
    );
    expect(blocks[0]).toEqual({
      kind: 'toc',
      entries: [
        { depth: 0, number: '1.', text: 'Intro', anchor: 'heading-7' },
        { depth: 1, number: '1.1', text: 'Part one', anchor: 'heading-16' },
        { depth: 1, number: '1.2', text: 'Two', anchor: 'heading-68' }
      ]
    });
  });

  it('accepts any case and leaves no anchor for headings inside callouts', () => {
    const blocks = buildPdfDocument('[toc]\n\n> [!callout]\n> ## Inner');
    expect(blocks[0]).toEqual({
      kind: 'toc',
      entries: [{ depth: 0, number: '1.', text: 'Inner', anchor: null }]
    });
  });

  it('splits a [TOC] line out of a paragraph', () => {
    const blocks = buildPdfDocument('before\n[TOC]\nafter\n\n# H');
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'toc',
      'paragraph',
      'heading'
    ]);
  });
});

describe('buildPdfDocument — images', () => {
  it('reads the id, alt text and |N width of a stored image', () => {
    expect(single(`![A cat|300](autumn-image://${IMAGE_A})`)).toEqual({
      kind: 'images',
      images: [{ imageId: IMAGE_A, alt: 'A cat', width: 300 }]
    });
    expect(single(`![cat|300x200](autumn-image://${IMAGE_A})`)).toEqual({
      kind: 'images',
      images: [{ imageId: IMAGE_A, alt: 'cat', width: 300 }]
    });
    expect(single(`![](autumn-image://${IMAGE_A})`)).toEqual({
      kind: 'images',
      images: [{ imageId: IMAGE_A, alt: '', width: null }]
    });
  });

  it('puts a line of 2+ images in one row', () => {
    expect(
      buildPdfDocument(
        `![a|200](autumn-image://${IMAGE_A}) ![b](autumn-image://${IMAGE_B})\n![c](autumn-image://${IMAGE_A})`
      )
    ).toEqual([
      {
        kind: 'images',
        images: [
          { imageId: IMAGE_A, alt: 'a', width: 200 },
          { imageId: IMAGE_B, alt: 'b', width: null }
        ]
      },
      {
        kind: 'images',
        images: [{ imageId: IMAGE_A, alt: 'c', width: null }]
      }
    ]);
  });

  it('splits images out of text, keeping the reading order', () => {
    const blocks = buildPdfDocument(
      `Before ![x](autumn-image://${IMAGE_A}) after\nnext line`
    );
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'images',
      'paragraph'
    ]);
    const [before, , after] = blocks;
    expect(before.kind === 'paragraph' && runsOf(before.content)).toEqual([
      'Before'
    ]);
    expect(after.kind === 'paragraph' && runsOf(after.content)).toEqual([
      'after next line'
    ]);
  });

  it('marks images that are not app images as missing (no id)', () => {
    expect(single('![remote](https://example.com/a.png)')).toEqual({
      kind: 'images',
      images: [{ imageId: null, alt: 'remote', width: null }]
    });
    expect(single('![bad](autumn-image://not-a-uuid)')).toEqual({
      kind: 'images',
      images: [{ imageId: null, alt: 'bad', width: null }]
    });
  });

  it('collects each stored image id once, including nested ones', () => {
    const blocks = buildPdfDocument(
      `![a](autumn-image://${IMAGE_A})\n\n- ![b](autumn-image://${IMAGE_B})\n\n> [!callout]\n> ![a again](autumn-image://${IMAGE_A.toUpperCase()})\n\n![x](https://example.com/x.png)`
    );
    expect(collectPdfImageIds(blocks)).toEqual([IMAGE_A, IMAGE_B]);
  });
});

describe('buildPdfDocument — column layouts', () => {
  const LAYOUT = [
    'Before',
    '',
    ':::: columns',
    '::: {.column width="40%"}',
    '## Left head',
    '',
    `![a](autumn-image://${'3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f'})`,
    ':::',
    '::: column',
    '- item',
    '',
    'Text with [[Plan]]',
    ':::',
    '::::',
    'After'
  ].join('\n');

  it('builds the columns side by side with their widths, without the fences', () => {
    const blocks = buildPdfDocument(LAYOUT);
    expect(blocks.map(block => block.kind)).toEqual([
      'paragraph',
      'columns',
      'paragraph'
    ]);
    const layout = blocks[1];
    if (layout.kind !== 'columns') {
      throw new Error('No columns');
    }
    expect(layout.columns.map(column => column.weight)).toEqual([40, 60]);
    expect(layout.columns[0].blocks.map(block => block.kind)).toEqual([
      'heading',
      'images'
    ]);
    expect(layout.columns[1].blocks.map(block => block.kind)).toEqual([
      'list',
      'paragraph'
    ]);
    expect(JSON.stringify(blocks)).not.toContain(':::');
    expect(collectPdfImageIds(blocks)).toEqual([
      '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f'
    ]);
  });

  it('lists headings inside columns in the table of contents, with anchors', () => {
    const blocks = buildPdfDocument(`[TOC]\n\n# Top\n\n${LAYOUT}\n\n# End`);
    const toc = blocks[0];
    expect(
      toc.kind === 'toc' ? toc.entries.map(entry => entry.text) : []
    ).toEqual(['Top', 'Left head', 'End']);
    expect(
      toc.kind === 'toc'
        ? toc.entries.every(entry => entry.anchor !== null)
        : false
    ).toBe(true);
  });

  it('keeps text that is no valid layout as text', () => {
    const blocks = buildPdfDocument(
      ':::: columns\n::: column\nalone\n:::\n::::'
    );
    expect(blocks.map(block => block.kind)).toEqual(['paragraph']);
  });
});

describe('buildPdfDocument — robustness', () => {
  it('returns no blocks for an empty note', () => {
    expect(buildPdfDocument('')).toEqual([]);
    expect(buildPdfDocument('\n\n  \n')).toEqual([]);
  });

  it('normalizes Windows line endings', () => {
    expect(paragraphOf('one\r\ntwo')).toEqual(['one two']);
  });
});

describe('meeting placeholders (shared vectors)', () => {
  const vectors: { ids: { name: string; content: string; ids: string[] }[] } =
    vectorsJson;

  /** Meeting placeholders anywhere in `blocks` (columns included). */
  function meetingCount(blocks: ReadonlyArray<PdfBlock>): number {
    return JSON.stringify(blocks).split('"kind":"meeting"').length - 1;
  }

  it.each(vectors.ids.map(item => [item.name, item] as const))(
    'meeting placeholders: %s',
    (_, item) => {
      expect(meetingCount(buildPdfDocument(item.content))).toBe(
        item.ids.length
      );
    }
  );
});
