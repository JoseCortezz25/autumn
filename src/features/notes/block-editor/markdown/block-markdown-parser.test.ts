import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { createBlockEditorExtensions } from '../extensions/block-editor-extensions';
import { parseNativeBlock } from './block-markdown-parser';
import { renderBlockMarkdown } from './block-markdown-renderer';
import { segmentMarkdown } from './markdown-segmenter';

const schema = getSchema(createBlockEditorExtensions());

/** The single block of `source`, parsed natively (or `null`). */
function parse(source: string): JSONContent | null {
  const { blocks } = segmentMarkdown(source);
  expect(blocks).toHaveLength(1);
  return parseNativeBlock(blocks[0]);
}

function roundTrip(source: string): string | null {
  const json = parse(source);
  return json ? renderBlockMarkdown(schema.nodeFromJSON(json)) : null;
}

function marksOf(json: JSONContent | null): string[][] {
  return (json?.content ?? []).map(child =>
    (child.marks ?? []).map(mark => mark.type)
  );
}

describe('native blocks render back to their exact source', () => {
  it.each([
    ['paragraph', 'Plain text with two lines\nand a soft break'],
    ['hard break (spaces)', 'line one  \nline two'],
    ['hard break (backslash)', 'line one\\\nline two'],
    ['leading spaces', '  indented paragraph'],
    ['bold / italic', '**b** __b__ *i* _i_ ***both***'],
    ['strike, underline, code', '~~s~~ ++u++ `c` ``a ` b``'],
    ['highlights', '==y== =={green}g== =={yellow}tagged=='],
    ['text colors', '=={red:text}r== =={blue:text}**b**== =={gray:text}g=='],
    [
      'links',
      '[t](https://a.b) [t](https://a.b "Title") <https://c.d> www.e.f'
    ],
    ['bold around a link', '**[bold link](https://a.b)** text'],
    ['bold inside a link', '[**inner**](https://a.b) text'],
    ['nested marks', '++*underlined italic*++ and =={blue}**bold**=='],
    ['bold code', '**`code`** text'],
    ['literal syntax', '\\*not em\\* &amp; ~sub~ ^sup^ :smile: C++ ==open'],
    ['heading', '## Title with **bold**'],
    ['empty heading', '###'],
    ['rule', '- - -'],
    ['bullet list', '* one\n* two\n  * nested'],
    ['loose list', '- one\n\n- two'],
    ['mixed gaps', '- one\n- two\n\n\n- three'],
    ['four-space nesting', '- one\n    - nested'],
    ['lazy continuation', '- item\ncontinued'],
    ['ordered list', '3) three\n4) four'],
    ['repeated numbers', '1. a\n1. b\n1. c'],
    ['non-sequential ordered list', '1. first\n3. third\n5. fifth'],
    ['out-of-order numbered list', '2) two\n1) one\n10) ten'],
    ['loose non-sequential ordered list', '1. a\n\n4. d\n\n2. b'],
    ['task list', '- [ ] open\n- [x] done\n  - [ ] nested'],
    ['item with paragraphs', '- first\n\n  second'],
    ['quote', '> quoted\n>\n> second paragraph'],
    ['nested quote', '> > inner'],
    ['tight quote', '> # Heading\n> text'],
    ['fence', '```ts title="x"\nconst a = 1;\n\nconst b = 2;\n```'],
    ['tilde fence', '~~~~\ncode\n~~~~'],
    ['empty fence', '```\n```'],
    ['code in a list', '- item\n\n  ```sh\n  echo hi\n  ```'],
    [
      'nested mixed list (tight bullet parent)',
      '- parent\n  - [ ] task\n  - plain'
    ],
    [
      'nested mixed list (loose bullet parent, tight children)',
      '- parent\n\n  - [ ] task\n  - plain'
    ],
    [
      'nested mixed list (loose bullet parent, loose children)',
      '- parent\n\n  - [ ] task\n\n  - plain'
    ],
    [
      'nested mixed list (tight task parent)',
      '- [ ] parent\n  - [ ] task\n  - plain'
    ],
    [
      'nested mixed list (loose task parent with extra blank line)',
      '- [ ] parent\n\n  - [ ] task\n\n\n  - plain'
    ],
    ['mixed list in tight quote', '> - [ ] a\n> - b'],
    ['mixed list in loose quote (tight runs)', '> intro\n>\n> - [ ] a\n> - b'],
    ['mixed list in loose quote (loose runs)', '> - [ ] a\n>\n> - b']
  ])('%s', (_, source) => {
    expect(roundTrip(source)).toBe(source);
  });
});

describe('Phase 3 constructs render back to their exact source', () => {
  const image = 'autumn-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
  it.each([
    ['closing heading marks', '## Title ##'],
    ['indented heading', '  ### Indented'],
    ['heading trailing spaces', '## Title  '],
    ['empty heading with a space', '# '],
    ['uppercase task', '- [X] done\n- [ ] open'],
    ['setext heading', 'Title\n==='],
    ['setext heading 2', 'Sub *title*\n---'],
    ['indented code', '    code\n\n    more'],
    ['wikilinks', 'See [[Note]], [[Note|alias]] and [[ spaced ]].'],
    ['wikilink in bold', '**[[Note]]** and ==[[x|y]]=='],
    ['embed-style wikilink', 'an embed ![[Embedded note]] here'],
    ['triple brackets', '[[[Inner]]]'],
    ['escaped wikilink', '\\[[Not a link]]'],
    ['image', `![alt|300](${image})`],
    ['titled image', `![t](${image} "A title")`],
    ['image row', `![a|240](${image}) ![b](${image})`],
    ['inline image', `Text ![x](${image}) after`],
    ['remote image', '![cat](https://example.com/c.png)'],
    ['image in a link', `[![a](${image})](https://example.com)`],
    ['image in a list', `- ![a](${image})\n- text`],
    ['table', '| a | b |\n| :- | -: |\n| 1 | 2 |'],
    ['compact table', '|Compact|Table|\n|-|:-:|\n|1|2|'],
    [
      'callout',
      '> [!callout blue lightbulb]\n> Body **bold**.\n> Second line.'
    ],
    ['bare callout', '> [!CALLOUT Purple Pin]'],
    ['spaced callout', '> [!callout teal check]\n>\n> - a\n> - b'],
    [
      'callout with tight mixed list',
      '> [!callout blue info]\n> - [ ] a\n> - b'
    ],
    [
      'loose callout with tight mixed list',
      '> [!callout teal check]\n>\n> Body.\n>\n> - a\n> - [ ] b'
    ],
    [
      'loose callout with spaced mixed list',
      '> [!callout green check]\n> - [ ] a\n>\n>\n> - b'
    ],
    ['callout without spaces', '>[!callout gray info]\n>No space.'],
    ['toc', '  [toc]  '],
    [
      'database',
      '~~~autumn-database\n8d2e3f4a-5b6c-4d7e-9f80-a1b2c3d4e5f6\n~~~'
    ]
  ])('%s', (_, source) => {
    expect(roundTrip(source)).toBe(source);
  });
});

describe('blocks that stay Markdown source', () => {
  it.each([
    ['unclosed fence', '```js\nconst a = 1;'],
    ['ordered task list', '1. [ ] task'],
    ['heading in a list item', '- # heading'],
    ['reference-style link title', "[t](https://a.b 'single')"],
    ['angle-bracket link', '[t](<https://a.b>)'],
    ['lazy quote line', '> quote\nlazy'],
    [
      'contradicting mark nesting',
      '**[a](https://a.b)** and [**b**](https://a.b)'
    ]
  ])('%s', (_, source) => {
    expect(roundTrip(source)).not.toBe(source);
  });

  it.each([
    ['inline HTML', 'a <b>b</b>'],
    ['HTML block', '<div>\nx\n</div>'],
    ['reference definition', '[ref]: https://a.b'],
    ['toc inside a paragraph', 'a\n[TOC]\nb'],
    ['mixed ordered task list', '1. [ ] a\n2. b'],
    ['tab-indented code', '\tcode'],
    ['unknown text color', '=={magenta:text}x==']
  ])('%s is never native', (_, source) => {
    expect(parse(source)).toBeNull();
  });
});

describe('parsed structure', () => {
  it('keeps delimiter styles in mark attributes', () => {
    const json = parse('__b__ _i_');
    expect(json?.content?.[0].marks?.[0]).toEqual({
      type: 'bold',
      attrs: { delimiter: '__' }
    });
    expect(json?.content?.[2].marks?.[0]).toEqual({
      type: 'italic',
      attrs: { delimiter: '_' }
    });
  });

  it('reads highlight colors, with no tag as null', () => {
    const json = parse('==a== =={teal}b==');
    expect(json?.content?.[0].marks?.[0].attrs).toEqual({ color: null });
    expect(json?.content?.[2].marks?.[0].attrs).toEqual({ color: 'teal' });
  });

  it('reads text colors as a textColor mark', () => {
    const json = parse('=={red:text}a== b');
    expect(json?.content?.[0].marks).toEqual([
      { type: 'textColor', attrs: { color: 'red' } }
    ]);
  });

  it('turns soft and hard breaks into break nodes with their marker', () => {
    const json = parse('a\nb  \nc');
    expect(json?.content?.map(child => child.type)).toEqual([
      'text',
      'hardBreak',
      'text',
      'hardBreak',
      'text'
    ]);
    expect(json?.content?.[1].attrs).toEqual({ marker: '' });
    expect(json?.content?.[3].attrs).toEqual({ marker: '  ' });
  });

  it('keeps escapes and entities as the literal text Live shows', () => {
    const node = schema.nodeFromJSON(parse('\\*a\\* &amp;') ?? {});
    expect(node.childCount).toBe(1);
    expect(node.textContent).toBe('\\*a\\* &amp;');
  });

  it('records a non-default mark nesting on the textblock', () => {
    expect(parse('++*a*++')?.attrs?.markOrder).toBe(
      'link,bold,strike,underline,italic,highlight,textColor,code'
    );
    expect(parse('*++a++*')?.attrs?.markOrder).toBeNull();
  });

  it('builds task lists with checked states', () => {
    const json = parse('- [ ] a\n- [x] b');
    expect(json?.type).toBe('taskList');
    expect(json?.content?.map(item => item.attrs?.checked)).toEqual([
      false,
      true
    ]);
  });

  it('keeps the list style in attributes', () => {
    expect(parse('+ a\n+ b')?.attrs).toMatchObject({
      marker: '+',
      tight: true
    });
    expect(parse('2) a\n2) b')?.attrs).toMatchObject({
      start: 2,
      delimiter: ')',
      numbering: 'repeat'
    });
  });

  it('makes http(s) and www. bare URLs and autolinks link chips', () => {
    const json = parse('<https://a.b> www.c.d **https://e.f/g**');
    expect(
      json?.content?.map(child => [child.type, child.attrs ?? null])
    ).toEqual([
      ['linkChip', { href: 'https://a.b', markdownStyle: 'autolink' }],
      ['text', null],
      ['linkChip', { href: 'www.c.d', markdownStyle: 'bare' }],
      ['text', null],
      ['linkChip', { href: 'https://e.f/g', markdownStyle: 'bare' }]
    ]);
    expect(marksOf(json)).toEqual([[], [], [], [], ['bold']]);
  });

  it('keeps other bare links (emails, mailto:) as text with their style', () => {
    const json = parse('<mailto:a@b.c> and a@b.c');
    expect(json?.content?.map(child => child.type)).toEqual([
      'text',
      'text',
      'text'
    ]);
    expect(marksOf(json)).toEqual([['link'], [], ['link']]);
  });

  it('round-trips link chips byte for byte', () => {
    for (const source of [
      'see https://example.com/a?b=1&c=2#d, then <https://x.y/z>.',
      '**https://a.b** and ==www.c.d== ++<https://e.f>++',
      'https://contoso.sharepoint.com/sites/T/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FT%2F01_GENERAL%20INFO',
      '[text](https://a.b) next to https://a.b'
    ]) {
      expect(roundTrip(source)).toBe(source);
    }
  });
});

describe('rendering edited content', () => {
  it('writes new blocks in the default style', () => {
    const node = schema.nodeFromJSON({
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'a' }] }
          ]
        },
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'b' }] }
          ]
        }
      ]
    });
    expect(renderBlockMarkdown(node)).toBe('- a\n- b');
  });

  it('keeps blanks at the edges of a mark outside its delimiters', () => {
    const bold = schema.marks.bold.create();
    const node = schema.nodes.paragraph.create(null, [
      schema.text('a '),
      schema.text('bold ', [bold]),
      schema.text('text')
    ]);
    expect(renderBlockMarkdown(node)).toBe('a **bold** text');
  });

  it('nests marks that overlap partially', () => {
    const bold = schema.marks.bold.create();
    const italic = schema.marks.italic.create();
    const node = schema.nodes.paragraph.create(null, [
      schema.text('a', [bold, italic]),
      schema.text('b', [bold])
    ]);
    expect(renderBlockMarkdown(node)).toBe('***a*b**');
  });

  it('writes a task toggle as one changed character', () => {
    const json = parse('- [ ] a\n- [ ] b');
    const node = schema.nodeFromJSON(json ?? {});
    const toggled = node.copy(
      node.content.replaceChild(
        1,
        node
          .child(1)
          .type.create(
            { ...node.child(1).attrs, checked: true },
            node.child(1).content
          )
      )
    );
    expect(renderBlockMarkdown(toggled)).toBe('- [ ] a\n- [x] b');
  });

  it('keeps the info string of a code block unless the language changed', () => {
    const json = parse('```py title="x"\nprint(1)\n```');
    const node = schema.nodeFromJSON(json ?? {});
    expect(renderBlockMarkdown(node)).toBe('```py title="x"\nprint(1)\n```');
    const retyped = node.type.create(
      { ...node.attrs, language: 'ts' },
      node.content
    );
    expect(renderBlockMarkdown(retyped)).toBe('```ts\nprint(1)\n```');
  });
});
