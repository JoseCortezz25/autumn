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
    ['task list', '- [ ] open\n- [x] done\n  - [ ] nested'],
    ['item with paragraphs', '- first\n\n  second'],
    ['quote', '> quoted\n>\n> second paragraph'],
    ['nested quote', '> > inner'],
    ['tight quote', '> # Heading\n> text'],
    ['fence', '```ts title="x"\nconst a = 1;\n\nconst b = 2;\n```'],
    ['tilde fence', '~~~~\ncode\n~~~~'],
    ['empty fence', '```\n```'],
    ['code in a list', '- item\n\n  ```sh\n  echo hi\n  ```']
  ])('%s', (_, source) => {
    expect(roundTrip(source)).toBe(source);
  });
});

describe('blocks that stay Markdown source', () => {
  it.each([
    ['closing heading marks', '## Title ##'],
    ['unclosed fence', '```js\nconst a = 1;'],
    ['ordered task list', '1. [ ] task'],
    ['uppercase task', '- [X] done'],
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
    ['image', '![alt](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)'],
    ['wikilink', 'See [[Note]]'],
    ['inline HTML', 'a <b>b</b>'],
    ['table', '| a |\n| - |\n| 1 |'],
    ['callout', '> [!callout blue]\n> body'],
    ['toc', '[TOC]'],
    ['setext heading', 'Title\n==='],
    ['indented code', '    code']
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
      'link,bold,strike,underline,italic,highlight,code'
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

  it('marks bare URLs and autolinks with their style', () => {
    expect(marksOf(parse('<https://a.b> www.c.d'))).toEqual([
      ['link'],
      [],
      ['link']
    ]);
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
