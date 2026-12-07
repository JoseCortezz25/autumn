import { beforeAll, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import {
  IMAGE_PLACEMENTS,
  collectTocHeadings,
  documentReplacement,
  numberTocEntries,
  planLivePreview,
  planRawHighlights,
  taskToggleChange
} from './live-preview-plan';
import type { LivePreviewItem, SelectionSpan } from './live-preview-plan';
import { buildLinkTitleIndex } from '../model/link-resolution';
import { resolveCodeLanguage } from './code-languages';
import { highlightSyntax } from './highlight-syntax';
import vectorsJson from '../../../../docs/contracts/meeting-marker-vectors.json';
import { underlineSyntax } from './underline-syntax';

function stateOf(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      EditorState.lineSeparator.of('\n'),
      markdown({
        base: markdownLanguage,
        extensions: [highlightSyntax, underlineSyntax]
      })
    ]
  });
}

function plan(doc: string, selection: SelectionSpan[] = []) {
  const state = stateOf(doc);
  return { state, items: planLivePreview(state, selection) };
}

function hiddenText(state: EditorState, items: LivePreviewItem[]): string[] {
  return items
    .filter(item => item.kind === 'hide')
    .map(item => state.sliceDoc(item.from, item.to));
}

const IMAGE_ID = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';

describe('planLivePreview: hidden markup', () => {
  const doc = '# Title\n\nSome **bold** and _em_ and ~~old~~ and `code`.';

  it('hides heading, emphasis, strike and code marks when unfocused', () => {
    const { state, items } = plan(doc);
    expect(hiddenText(state, items)).toEqual([
      '# ',
      '**',
      '**',
      '_',
      '_',
      '~~',
      '~~',
      '`',
      '`'
    ]);
    expect(items).toContainEqual({
      kind: 'line',
      from: 0,
      className: 'cm-lp-heading cm-lp-h1'
    });
  });

  it('reveals only the lines touched by the selection', () => {
    const { state, items } = plan(doc, [{ from: 2, to: 2 }]);
    // Heading line is revealed (marks muted), the paragraph stays rendered.
    expect(hiddenText(state, items)).toEqual([
      '**',
      '**',
      '_',
      '_',
      '~~',
      '~~',
      '`',
      '`'
    ]);
    const paragraphCursor = doc.indexOf('bold');
    const revealedBody = plan(doc, [
      { from: paragraphCursor, to: paragraphCursor }
    ]);
    expect(hiddenText(revealedBody.state, revealedBody.items)).toEqual(['# ']);
  });

  it('hides link syntax and keeps the href on the styled text', () => {
    const { state, items } = plan('See [docs](https://example.com) now');
    expect(hiddenText(state, items)).toEqual(['[', '](https://example.com)']);
    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'mark',
        className: 'cm-lp-link',
        href: 'https://example.com'
      })
    );
  });

  it('hides blockquote marks', () => {
    const { state, items } = plan('> quoted');
    expect(hiddenText(state, items)).toEqual(['> ']);
  });
});

describe('planLivePreview: widgets', () => {
  it('replaces an image-only line and shows it under the line while editing', () => {
    const doc = `Intro\n![a cat](autumn-image://${IMAGE_ID})\nEnd`;
    const lineFrom = doc.indexOf('![');
    const lineTo = doc.indexOf('\nEnd');
    const unfocused = plan(doc).items.find(item => item.kind === 'image');
    expect(unfocused).toEqual({
      kind: 'image',
      from: lineFrom,
      to: lineTo,
      src: `autumn-image://${IMAGE_ID}`,
      alt: 'a cat',
      width: null,
      indent: 0,
      placement: IMAGE_PLACEMENTS.replaceLine
    });
    const editing = plan(doc, [{ from: lineFrom + 1, to: lineFrom + 1 }]);
    expect(editing.items.find(item => item.kind === 'image')).toMatchObject({
      from: lineTo,
      to: lineTo,
      placement: IMAGE_PLACEMENTS.afterLine
    });
  });

  it('reads an Obsidian `|N` width and strips it from the alt', () => {
    const doc = `![a cat|300x200](autumn-image://${IMAGE_ID})`;
    expect(plan(doc).items.find(item => item.kind === 'image')).toMatchObject({
      alt: 'a cat',
      width: 300,
      placement: IMAGE_PLACEMENTS.replaceLine
    });
  });

  it('renders an image that is the only content of a list item at full size', () => {
    const doc = `- Parent\n  - ![shot|240](autumn-image://${IMAGE_ID})\n  - After`;
    const imageFrom = doc.indexOf('![');
    const imageTo = doc.indexOf(')', imageFrom) + 1;
    const { items } = plan(doc);
    expect(items.find(item => item.kind === 'image')).toEqual({
      kind: 'image',
      from: imageFrom,
      to: imageTo,
      src: `autumn-image://${IMAGE_ID}`,
      alt: 'shot',
      width: 240,
      indent: 4,
      placement: IMAGE_PLACEMENTS.listItem
    });
    // The bullet stays: only the image syntax is replaced.
    expect(items.filter(item => item.kind === 'bullet')).toHaveLength(3);
  });

  it('shows a list item image under its revealed line, indented to the text', () => {
    const doc = `1. ![](autumn-image://${IMAGE_ID})`;
    const { items } = plan(doc, [{ from: 5, to: 5 }]);
    expect(items.find(item => item.kind === 'image')).toMatchObject({
      from: doc.length,
      to: doc.length,
      indent: 3,
      placement: IMAGE_PLACEMENTS.afterLine
    });
  });

  it('keeps images mixed with list item text inline', () => {
    const doc = `- see ![icon](autumn-image://${IMAGE_ID}) here`;
    expect(plan(doc).items.find(item => item.kind === 'image')).toMatchObject({
      placement: IMAGE_PLACEMENTS.inline,
      indent: 0
    });
  });

  it('renders task checkboxes unless the selection touches the marker', () => {
    const doc = '- [ ] open\n- [x] done';
    const { items } = plan(doc, [{ from: 9, to: 9 }]);
    expect(items.filter(item => item.kind === 'task')).toEqual([
      { kind: 'task', from: 0, to: 6, isChecked: false },
      { kind: 'task', from: 11, to: 17, isChecked: true }
    ]);
    const onMarker = plan(doc, [{ from: 3, to: 3 }]).items;
    expect(onMarker.filter(item => item.kind === 'task')).toHaveLength(1);
  });

  it('renders bullets, rules and tables; selection never reveals a table', () => {
    const doc = '- one\n\n---\n\n| A | B |\n| :-- | --: |\n| 1 | 2 |';
    const { items } = plan(doc);
    expect(items.some(item => item.kind === 'bullet')).toBe(true);
    expect(items.some(item => item.kind === 'rule')).toBe(true);
    expect(items.find(item => item.kind === 'table')).toMatchObject({
      table: {
        header: ['A', 'B'],
        rows: [['1', '2']],
        alignments: ['left', 'right']
      }
    });
    const tableCursor = doc.indexOf('| 1');
    const editing = plan(doc, [{ from: tableCursor, to: tableCursor }]).items;
    expect(editing.some(item => item.kind === 'table')).toBe(true);
  });

  it('keeps the table widget with its exact source lines', () => {
    const doc = '| A | B |\n| :-- | --: |\n| 1 | 2 |';
    const table = plan(doc).items.find(item => item.kind === 'table');
    expect(table).toMatchObject({ from: 0, to: doc.length, source: doc });
  });

  it('keeps the source of a table that cannot be parsed', () => {
    const doc = '| A | B |\n| not a delimiter |\n| 1 | 2 |';
    const items = plan(doc).items;
    expect(items.some(item => item.kind === 'table')).toBe(false);
  });

  it('never renders raw HTML', () => {
    const { items } = plan('<script>alert(1)</script>\n\n<b>x</b>');
    expect(items).toEqual([]);
  });
});

describe('planLivePreview: image rows', () => {
  const OTHER_IMAGE_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const first = `![left|300](autumn-image://${IMAGE_ID})`;
  const second = `![right](autumn-image://${OTHER_IMAGE_ID})`;

  /** Source range of `syntax` in `doc`, searching from `fromIndex`. */
  function rangeOf(doc: string, syntax: string, fromIndex = 0) {
    const from = doc.indexOf(syntax, fromIndex);
    return { from, to: from + syntax.length };
  }

  function rowsOf(items: LivePreviewItem[]) {
    return items.filter(item => item.kind === 'image-row');
  }

  it('renders a line of two images as one row that replaces the line', () => {
    const doc = `Intro\n${first} ${second}\nEnd`;
    const { items } = plan(doc);
    expect(items.some(item => item.kind === 'image')).toBe(false);
    expect(rowsOf(items)).toEqual([
      {
        kind: 'image-row',
        from: doc.indexOf(first),
        to: doc.indexOf('\nEnd'),
        indent: 0,
        placement: IMAGE_PLACEMENTS.replaceLine,
        images: [
          {
            ...rangeOf(doc, first),
            src: `autumn-image://${IMAGE_ID}`,
            alt: 'left',
            width: 300
          },
          {
            ...rangeOf(doc, second),
            src: `autumn-image://${OTHER_IMAGE_ID}`,
            alt: 'right',
            width: null
          }
        ]
      }
    ]);
  });

  it('shows the row under its source line while the caret is on it', () => {
    const doc = `Intro\n${first} ${second}\nEnd`;
    const lineTo = doc.indexOf('\nEnd');
    const caret = doc.indexOf(second) + 3;
    const { items } = plan(doc, [{ from: caret, to: caret }]);
    expect(items.some(item => item.kind === 'image')).toBe(false);
    expect(rowsOf(items)).toEqual([
      expect.objectContaining({
        from: lineTo,
        to: lineTo,
        indent: 0,
        placement: IMAGE_PLACEMENTS.afterLine,
        // Each image keeps its own source range (resize edits only its `|N`).
        images: [
          expect.objectContaining(rangeOf(doc, first)),
          expect.objectContaining(rangeOf(doc, second))
        ]
      })
    ]);
  });

  it('reads the width of each image from its own `|N`', () => {
    const doc = `![a|120](autumn-image://${IMAGE_ID})  ![b](autumn-image://${IMAGE_ID}) ![c|480x200](autumn-image://${OTHER_IMAGE_ID}) `;
    const [row] = rowsOf(plan(doc).items);
    expect(row).toMatchObject({
      from: 0,
      to: doc.length,
      placement: IMAGE_PLACEMENTS.replaceLine,
      images: [
        { alt: 'a', width: 120 },
        { alt: 'b', width: null },
        { alt: 'c', width: 480 }
      ]
    });
  });

  it('accepts images written with no space between them', () => {
    const doc = `${first}${second}`;
    expect(rowsOf(plan(doc).items)).toEqual([
      expect.objectContaining({
        from: 0,
        to: doc.length,
        images: [
          expect.objectContaining(rangeOf(doc, first)),
          expect.objectContaining(rangeOf(doc, second))
        ]
      })
    ]);
  });

  it('plans one row per line, even inside one paragraph', () => {
    const doc = `${first} ${second}\n${second} ${first}`;
    const rows = rowsOf(plan(doc).items);
    const secondLine = doc.indexOf('\n') + 1;
    expect(rows).toEqual([
      expect.objectContaining({ from: 0, to: secondLine - 1 }),
      expect.objectContaining({ from: secondLine, to: doc.length })
    ]);
    expect(rows[1]).toMatchObject({
      images: [
        rangeOf(doc, second, secondLine),
        rangeOf(doc, first, secondLine)
      ]
    });
  });

  it('renders a list item row next to its marker, indented when revealed', () => {
    const doc = `- ${first} ${second}`;
    const { items } = plan(doc);
    expect(rowsOf(items)).toEqual([
      expect.objectContaining({
        from: doc.indexOf(first),
        to: doc.length,
        indent: 2,
        placement: IMAGE_PLACEMENTS.listItem
      })
    ]);
    // The bullet stays: only the image syntax is replaced.
    expect(items.filter(item => item.kind === 'bullet')).toHaveLength(1);
    const caret = doc.indexOf(second) + 3;
    const editing = plan(doc, [{ from: caret, to: caret }]).items;
    expect(rowsOf(editing)).toEqual([
      expect.objectContaining({
        from: doc.length,
        to: doc.length,
        indent: 2,
        placement: IMAGE_PLACEMENTS.afterLine
      })
    ]);
  });

  it('keeps a single image line as one image', () => {
    const doc = first;
    const { items } = plan(doc);
    expect(rowsOf(items)).toEqual([]);
    expect(items.filter(item => item.kind === 'image')).toEqual([
      expect.objectContaining({
        from: 0,
        to: doc.length,
        width: 300,
        placement: IMAGE_PLACEMENTS.replaceLine
      })
    ]);
  });

  it('keeps images mixed with text as inline thumbnails', () => {
    for (const doc of [
      `${first} ${second} caption`,
      `See ${first} ${second}`,
      `- ${first} and ${second}`
    ]) {
      const { items } = plan(doc);
      expect(rowsOf(items)).toEqual([]);
      expect(
        items.filter(item => item.kind === 'image').map(item => item.placement)
      ).toEqual([IMAGE_PLACEMENTS.inline, IMAGE_PLACEMENTS.inline]);
    }
  });

  it('leaves images in tables and quotes to their own plan', () => {
    const table = plan(`| A |\n| --- |\n| ${first} ${second} |`).items;
    expect(rowsOf(table)).toEqual([]);
    expect(table.some(item => item.kind === 'table')).toBe(true);
    const quote = plan(`> ${first} ${second}`).items;
    expect(rowsOf(quote)).toEqual([]);
    expect(quote.filter(item => item.kind === 'image')).toHaveLength(2);
  });
});

describe('taskToggleChange', () => {
  it('flips only the marker character', () => {
    expect(taskToggleChange('- [ ] milk', 10)).toEqual({
      from: 13,
      to: 14,
      insert: 'x'
    });
    expect(taskToggleChange('  1. [X] done', 0)).toEqual({
      from: 6,
      to: 7,
      insert: ' '
    });
    expect(taskToggleChange('> * [x] quoted', 0)).toEqual({
      from: 5,
      to: 6,
      insert: ' '
    });
  });

  it('ignores lines that are not tasks', () => {
    expect(taskToggleChange('- plain', 0)).toBeNull();
    expect(taskToggleChange('[ ] not a list', 0)).toBeNull();
  });
});

describe('documentReplacement', () => {
  it('returns the minimal middle replacement', () => {
    expect(documentReplacement('hello world', 'hello brave world')).toEqual({
      from: 6,
      to: 6,
      insert: 'brave '
    });
    expect(documentReplacement('abc', 'abc')).toBeNull();
    expect(documentReplacement('aaa', 'aa')).toEqual({
      from: 2,
      to: 3,
      insert: ''
    });
  });

  it('keeps the stored text byte-identical, including CRLF', () => {
    const state = stateOf('a\r\nb');
    expect(state.doc.toString()).toBe('a\r\nb');
    const change = documentReplacement('a\r\nb', 'a\r\nbc');
    expect(change).toEqual({ from: 4, to: 4, insert: 'c' });
  });
});

describe('planLivePreview: wiki-links', () => {
  const index = buildLinkTitleIndex([
    { id: 'n1', title: 'Alpha', createdAt: 1 },
    { id: 'n2', title: 'Twin', createdAt: 2 },
    { id: 'n3', title: 'twin', createdAt: 3 }
  ]);
  const doc =
    'See [[Alpha|the first]], [[Twin]] and [[Ghost]].\n`[[Alpha]]`\n\n| a |\n| - |\n| [[Alpha]] |';

  function wikilinks(items: LivePreviewItem[]) {
    return items.flatMap(item =>
      item.kind === 'wikilink'
        ? [[item.label, item.target, item.resolution.state] as const]
        : []
    );
  }

  it('renders chips labelled by alias, with resolution state', () => {
    const state = stateOf(doc);
    const items = planLivePreview(state, [], index.resolve);
    expect(wikilinks(items)).toEqual([
      ['the first', 'Alpha', 'resolved'],
      ['Twin', 'Twin', 'ambiguous'],
      ['Ghost', 'Ghost', 'unresolved']
    ]);
  });

  it('skips code and links inside rendered tables', () => {
    const state = stateOf(doc);
    const items = planLivePreview(state, [], index.resolve);
    const chips = items.filter(item => item.kind === 'wikilink');
    expect(chips.every(item => item.from < doc.indexOf('`'))).toBe(true);
  });

  it('reveals only the link under the selection, as styled source', () => {
    const state = stateOf(doc);
    const caret = doc.indexOf('Twin') + 1;
    const items = planLivePreview(
      state,
      [{ from: caret, to: caret }],
      index.resolve
    );
    expect(wikilinks(items).map(([label]) => label)).toEqual([
      'the first',
      'Ghost'
    ]);
    const linkFrom = doc.indexOf('[[Twin');
    const linkTo = linkFrom + '[[Twin]]'.length;
    const marks = items.flatMap(item =>
      item.kind === 'mark' && item.from >= linkFrom && item.to <= linkTo
        ? [item]
        : []
    );
    expect(
      marks
        .slice(0, 3)
        .map(item => [state.sliceDoc(item.from, item.to), item.className])
    ).toEqual([
      ['[[', 'cm-lp-syntax'],
      ['Twin', 'cm-wikilink cm-wikilink--ambiguous'],
      [']]', 'cm-lp-syntax']
    ]);
  });

  it('defaults to unresolved without a title index', () => {
    const { items } = plan('[[Alpha]]');
    expect(wikilinks(items)).toEqual([['Alpha', 'Alpha', 'unresolved']]);
  });
});

describe('planLivePreview: reveal without reflow', () => {
  function marks(items: LivePreviewItem[], className: string) {
    return items.filter(
      item => item.kind === 'mark' && item.className.includes(className)
    );
  }

  it('hangs a revealed heading marker (with its space) into the margin', () => {
    const { state, items } = plan('## Title', [{ from: 4, to: 4 }]);
    const [mark] = marks(items, 'cm-lp-heading-mark');
    expect(mark && state.sliceDoc(mark.from, 'to' in mark ? mark.to : 0)).toBe(
      '## '
    );
  });

  it('gives bullets and their revealed source the same span', () => {
    const rendered = plan('- item').items.find(item => item.kind === 'bullet');
    expect(rendered).toMatchObject({ from: 0, to: 2 });
    const revealed = marks(
      plan('- item', [{ from: 1, to: 1 }]).items,
      'cm-lp-bullet-source'
    );
    expect(revealed).toEqual([expect.objectContaining({ from: 0, to: 2 })]);
  });

  it('marks nested indentation per ancestor level and sets the hanging indent', () => {
    const doc = '- a\n  - b\n    1. c';
    const { items } = plan(doc);
    const indents = marks(items, 'cm-lp-list-indent').map(item => [
      item.from,
      'to' in item ? item.to : 0
    ]);
    const third = doc.indexOf('    1.');
    expect(indents).toEqual([
      [4, 6],
      [third, third + 2],
      [third + 2, third + 4]
    ]);
    const lineClasses = items
      .filter(item => item.kind === 'line')
      .map(item => ('className' in item ? item.className : ''));
    expect(lineClasses).toEqual([
      'cm-lp-list-line cm-lp-hang-2',
      'cm-lp-list-line cm-lp-hang-4',
      'cm-lp-list-line cm-lp-hang-7'
    ]);
  });

  it('gives every item of an ordered list the width of its widest number', () => {
    const doc = Array.from({ length: 10 }, (_, i) => `${i + 1}. item`).join(
      '\n'
    );
    const { items } = plan(doc);
    const lineClasses = items
      .filter(item => item.kind === 'line')
      .map(item => ('className' in item ? item.className : ''));
    // "10. " is 4 units: "1. " … "9. " get the same column, so text lines up.
    expect(new Set(lineClasses)).toEqual(
      new Set(['cm-lp-list-line cm-lp-hang-4'])
    );
    const markClasses = items
      .filter(
        item =>
          item.kind === 'mark' &&
          'className' in item &&
          item.className.includes('cm-lp-ordered-mark')
      )
      .map(item => ('className' in item ? item.className : ''));
    expect(markClasses).toHaveLength(10);
    expect(new Set(markClasses)).toEqual(
      new Set(['cm-lp-ordered-mark cm-lp-marker-w4'])
    );
  });

  it('keeps the code language visible as a label', () => {
    const { items } = plan('```ts\nx\n```');
    expect(marks(items, 'cm-lp-code-lang')).toHaveLength(1);
  });
});

describe('planLivePreview: table of contents', () => {
  const tocItems = (items: LivePreviewItem[]) =>
    items.filter(item => item.kind === 'toc');

  it('renders a [TOC] line as nested, numbered heading entries', () => {
    const doc =
      '# Intro\n\n[TOC]\n\n## Setup **fast**\n### Install `pnpm`\n## Usage\n# Notes';
    const { items } = plan(doc);
    const from = doc.indexOf('[TOC]');
    expect(tocItems(items)).toEqual([
      {
        kind: 'toc',
        from,
        to: from + 5,
        entries: [
          { level: 1, depth: 0, number: '1.', text: 'Intro' },
          { level: 2, depth: 1, number: '1.1', text: 'Setup fast' },
          { level: 3, depth: 2, number: '1.1.1', text: 'Install pnpm' },
          { level: 2, depth: 1, number: '1.2', text: 'Usage' },
          { level: 1, depth: 0, number: '2.', text: 'Notes' }
        ]
      }
    ]);
  });

  it('matches the marker case-insensitively with surrounding blanks', () => {
    const { items } = plan('  [toc] \n# A');
    expect(tocItems(items)).toHaveLength(1);
    expect(plan('[TOC] here\n# A').items.some(i => i.kind === 'toc')).toBe(
      false
    );
  });

  it('shows the muted source while the selection is on the line', () => {
    const doc = '# A\n[TOC]';
    const { items } = plan(doc, [{ from: 6, to: 6 }]);
    expect(tocItems(items)).toEqual([]);
    expect(items).toContainEqual({
      kind: 'mark',
      from: 4,
      to: 9,
      className: 'cm-lp-syntax cm-lp-toc-source'
    });
  });

  it('ignores [TOC] and headings inside code blocks', () => {
    const doc =
      '```\n[TOC]\n# not a heading\n```\n\n    [TOC]\n\n[TOC]\n## Real';
    const { items } = plan(doc);
    const toc = tocItems(items);
    expect(toc).toHaveLength(1);
    expect(toc[0].from).toBe(doc.lastIndexOf('[TOC]'));
    expect(toc[0].kind === 'toc' && toc[0].entries).toEqual([
      { level: 2, depth: 0, number: '1.', text: 'Real' }
    ]);
  });

  it('plans an empty entry list when the note has no headings', () => {
    const { items } = plan('Just text\n\n[TOC]\n\nSetext\n===');
    const toc = tocItems(items);
    expect(toc).toHaveLength(1);
    expect(toc[0].kind === 'toc' && toc[0].entries).toEqual([]);
  });

  it('strips inline Markdown, escapes and wiki-links from heading text', () => {
    const doc =
      '# **Bold** _em_ [link](http://x) ~~old~~ \\* ##\n## [[Target|Alias]] and [[Plain]]\n###   \n#### ![pic](u)';
    expect(collectTocHeadings(stateOf(doc))).toEqual([
      { level: 1, text: 'Bold em link old *', from: 0 },
      {
        level: 2,
        text: 'Alias and Plain',
        from: doc.indexOf('## [[')
      },
      { level: 4, text: 'pic', from: doc.indexOf('####') }
    ]);
  });
});

describe('numberTocEntries', () => {
  const numbers = (levels: number[]) =>
    numberTocEntries(levels).map(entry => entry.number);

  it('numbers siblings and nests deeper levels', () => {
    expect(numbers([1, 2, 2, 3, 1, 2])).toEqual([
      '1.',
      '1.1',
      '1.2',
      '1.2.1',
      '2.',
      '2.1'
    ]);
  });

  it('nests skipped levels one step and keeps counting across them', () => {
    expect(numbers([1, 3, 2])).toEqual(['1.', '1.1', '1.2']);
    expect(numbers([3, 1, 2])).toEqual(['1.', '2.', '2.1']);
    expect(numberTocEntries([2, 4]).map(entry => entry.depth)).toEqual([0, 1]);
  });
});

describe('planLivePreview: nested code languages', () => {
  function nestedState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        EditorState.lineSeparator.of('\n'),
        markdown({
          base: markdownLanguage,
          codeLanguages: resolveCodeLanguage,
          extensions: [highlightSyntax, underlineSyntax]
        })
      ]
    });
  }

  beforeAll(async () => {
    await Promise.all(
      ['py', 'md'].map(name => resolveCodeLanguage(name)?.load())
    );
  });

  const doc =
    '# Real\n\n[TOC]\n\n```py\n# a python comment\nx = 1\n```\n\n```md\n# Inner heading\n[TOC]\n**bold**\n```';

  it('mounts the language grammar inside the fence', () => {
    const state = nestedState(doc);
    const comment = doc.indexOf('# a python');
    const tree = ensureSyntaxTree(state, doc.length, 5000);
    expect(tree?.resolveInner(comment + 2, 1).name).toBe('Comment');
  });

  it('never turns code comments or nested Markdown into headings or TOC entries', () => {
    const state = nestedState(doc);
    const items = planLivePreview(state, []);
    const headingLines = items.filter(
      item => item.kind === 'line' && item.className.startsWith('cm-lp-heading')
    );
    expect(headingLines).toEqual([
      { kind: 'line', from: 0, className: 'cm-lp-heading cm-lp-h1' }
    ]);
    const toc = items.filter(item => item.kind === 'toc');
    expect(toc).toHaveLength(1);
    expect(toc[0].from).toBe(doc.indexOf('[TOC]'));
    expect(toc[0].kind === 'toc' && toc[0].entries).toEqual([
      { level: 1, depth: 0, number: '1.', text: 'Real' }
    ]);
    expect(collectTocHeadings(state).map(heading => heading.text)).toEqual([
      'Real'
    ]);
    expect(hiddenText(state, items)).not.toContain('**');
  });
});

describe('planLivePreview: highlights', () => {
  /** Hidden ranges in document order. */
  function hiddenInOrder(state: EditorState, items: LivePreviewItem[]) {
    return hiddenText(
      state,
      [...items].sort((a, b) => a.from - b.from)
    );
  }

  function highlightMarks(state: EditorState, items: LivePreviewItem[]) {
    return items.flatMap(item =>
      item.kind === 'mark' && item.className.startsWith('cm-lp-highlight')
        ? [
            {
              text: state.sliceDoc(item.from, item.to),
              className: item.className
            }
          ]
        : []
    );
  }

  it('hides the markers and colors the text when unfocused', () => {
    const { state, items } = plan('a ==pen== and =={green}go== b');
    expect(hiddenInOrder(state, items)).toEqual([
      '==',
      '==',
      '==',
      '{green}',
      '=='
    ]);
    expect(highlightMarks(state, items)).toEqual([
      { text: 'pen', className: 'cm-lp-highlight cm-lp-highlight--yellow' },
      { text: 'go', className: 'cm-lp-highlight cm-lp-highlight--green' }
    ]);
  });

  it('mutes the markers while the selection touches the line', () => {
    const doc = '=={blue}sky==\n\n==other==';
    const { state, items } = plan(doc, [{ from: 9, to: 9 }]);
    expect(hiddenInOrder(state, items)).toEqual(['==', '==']);
    const muted = items.flatMap(item =>
      item.kind === 'mark' && item.className === 'cm-lp-syntax'
        ? [state.sliceDoc(item.from, item.to)]
        : []
    );
    expect(muted).toEqual(['==', '==', '{blue}']);
  });

  it('renders every color and falls back to yellow for unknown names', () => {
    const doc =
      '=={yellow}a== =={orange}b== =={red}c== =={pink}d== =={purple}e== ' +
      '=={blue}f== =={teal}g== =={green}h== =={gray}i== =={magenta}j==';
    const { state, items } = plan(doc);
    expect(highlightMarks(state, items).map(mark => mark.className)).toEqual([
      'cm-lp-highlight cm-lp-highlight--yellow',
      'cm-lp-highlight cm-lp-highlight--orange',
      'cm-lp-highlight cm-lp-highlight--red',
      'cm-lp-highlight cm-lp-highlight--pink',
      'cm-lp-highlight cm-lp-highlight--purple',
      'cm-lp-highlight cm-lp-highlight--blue',
      'cm-lp-highlight cm-lp-highlight--teal',
      'cm-lp-highlight cm-lp-highlight--green',
      'cm-lp-highlight cm-lp-highlight--gray',
      'cm-lp-highlight cm-lp-highlight--yellow'
    ]);
    // The unknown tag is text, never hidden.
    expect(highlightMarks(state, items)[9]?.text).toBe('{magenta}j');
  });

  it('ignores highlights inside inline code and fences', () => {
    const { state, items } = plan('`==a==`\n\n```\n==b==\n```');
    expect(highlightMarks(state, items)).toEqual([]);
    expect(hiddenInOrder(state, items)).not.toContain('==');
  });

  it('nests with bold', () => {
    const { state, items } = plan('==a **b** c== and **x ==y== z**');
    expect(hiddenInOrder(state, items)).toEqual([
      '==',
      '**',
      '**',
      '==',
      '**',
      '==',
      '==',
      '**'
    ]);
    expect(highlightMarks(state, items).map(mark => mark.text)).toEqual([
      'a **b** c',
      'y'
    ]);
  });

  it('keeps the markers visible in raw mode', () => {
    const state = stateOf('x =={pink}y== `==z==`');
    const items = planRawHighlights(state);
    expect(items).toEqual([
      {
        kind: 'mark',
        from: 10,
        to: 11,
        className: 'cm-lp-highlight cm-lp-highlight--pink'
      }
    ]);
  });

  function textColorMarks(state: EditorState, items: LivePreviewItem[]) {
    return items.flatMap(item =>
      item.kind === 'mark' && item.className.startsWith('cm-lp-text-color')
        ? [
            {
              text: state.sliceDoc(item.from, item.to),
              className: item.className
            }
          ]
        : []
    );
  }

  it('colors the text of a text color span and hides its tag', () => {
    const { state, items } = plan('a =={red:text}budget line== b');
    expect(hiddenInOrder(state, items)).toEqual(['==', '{red:text}', '==']);
    expect(textColorMarks(state, items)).toEqual([
      {
        text: 'budget line',
        className: 'cm-lp-text-color cm-lp-text-color--red'
      }
    ]);
    expect(highlightMarks(state, items)).toEqual([]);
  });

  it('mutes the text color tag while the selection touches the line', () => {
    const { state, items } = plan('=={blue:text}sky==', [{ from: 14, to: 14 }]);
    const muted = items.flatMap(item =>
      item.kind === 'mark' && item.className === 'cm-lp-syntax'
        ? [state.sliceDoc(item.from, item.to)]
        : []
    );
    expect(muted).toEqual(['==', '==', '{blue:text}']);
  });

  it('leaves an unknown text color uncolored', () => {
    const { state, items } = plan('=={magenta:text}x==');
    expect(textColorMarks(state, items)).toEqual([]);
    expect(highlightMarks(state, items)).toEqual([]);
  });

  it('colors text in raw mode and keeps code literal', () => {
    const state = stateOf('x =={teal:text}y== `=={red:text}z==`');
    expect(planRawHighlights(state)).toEqual([
      {
        kind: 'mark',
        from: 15,
        to: 16,
        className: 'cm-lp-text-color cm-lp-text-color--teal'
      }
    ]);
  });

  it('leaves highlight syntax out of TOC heading text', () => {
    const state = stateOf('# A =={green}key== idea');
    expect(collectTocHeadings(state).map(heading => heading.text)).toEqual([
      'A key idea'
    ]);
  });
});

describe('planLivePreview: underline', () => {
  function underlined(state: EditorState, items: LivePreviewItem[]): string[] {
    return items.flatMap(item =>
      item.kind === 'mark' && item.className === 'cm-lp-underline'
        ? [state.sliceDoc(item.from, item.to)]
        : []
    );
  }

  it('hides the `++` markers and underlines the text when unfocused', () => {
    const { state, items } = plan('a ++under++ b');
    expect(hiddenText(state, items)).toEqual(['++', '++']);
    expect(underlined(state, items)).toEqual(['++under++']);
  });

  it('shows the markers while the selection touches the line', () => {
    const { state, items } = plan('a ++under++ b', [{ from: 4, to: 4 }]);
    expect(hiddenText(state, items)).toEqual([]);
    expect(underlined(state, items)).toEqual(['++under++']);
  });

  it('leaves `C++` and code untouched', () => {
    const { state, items } = plan('C++ and D++ and `++x++`');
    expect(underlined(state, items)).toEqual([]);
    expect(hiddenText(state, items)).toEqual(['`', '`']);
  });
});

describe('database blocks', () => {
  const DATABASE_ID = '0a1b2c3d-0000-4000-8000-000000000001';
  const OTHER_ID = '0a1b2c3d-0000-4000-8000-000000000002';
  const fence = (id: string) => `\`\`\`autumn-database\n${id}\n\`\`\``;

  it('replaces a database fence with a database item when the caret is off it', () => {
    const doc = `Intro\n\n${fence(DATABASE_ID)}\n\n${fence(OTHER_ID)}`;
    const { items } = plan(doc);
    const databases = items.filter(item => item.kind === 'database');
    expect(databases).toEqual([
      {
        kind: 'database',
        from: 7,
        to: 7 + fence(DATABASE_ID).length,
        databaseId: DATABASE_ID,
        siblingDatabaseIds: [DATABASE_ID, OTHER_ID]
      },
      expect.objectContaining({ kind: 'database', databaseId: OTHER_ID })
    ]);
  });

  it('keeps the table when the selection touches it, so clicks reach the table', () => {
    const doc = fence(DATABASE_ID);
    const selected = plan(doc, [{ from: 5, to: 5 }]).items;
    expect(selected.some(item => item.kind === 'database')).toBe(true);
  });

  it('keeps the source when the fence is malformed', () => {
    const broken = plan('```autumn-database\nnope\n```').items;
    expect(broken.some(item => item.kind === 'database')).toBe(false);
  });
});

describe('meeting blocks (shared vectors)', () => {
  const vectors: { ids: { name: string; content: string; ids: string[] }[] } =
    vectorsJson;

  it.each(vectors.ids.map(item => [item.name, item] as const))(
    'meeting blocks: %s',
    (_, item) => {
      const ids = plan(item.content).items.flatMap(entry =>
        entry.kind === 'meeting' ? [entry.meetingId] : []
      );
      expect(ids).toEqual(item.ids);
    }
  );
});

describe('meeting blocks', () => {
  const MEETING_ID = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
  const marker = `<!-- meeting: ${MEETING_ID} -->`;

  it('replaces a meeting marker line with a meeting item', () => {
    const doc = `Intro\n\n${marker}\n\nAfter`;
    const meetings = plan(doc).items.filter(item => item.kind === 'meeting');
    expect(meetings).toEqual([
      { kind: 'meeting', from: 7, to: 7 + marker.length, meetingId: MEETING_ID }
    ]);
  });

  it('keeps the block when the caret is on its line, so clicks reach it', () => {
    const items = plan(marker, [{ from: 3, to: 3 }]).items;
    expect(items.some(item => item.kind === 'meeting')).toBe(true);
  });

  it('keeps other comments, indented markers and fenced markers as source', () => {
    for (const doc of [
      '<!-- table-widths: 100 auto -->',
      `  ${marker}`,
      `<!-- meeting: NOT-A-UUID -->`,
      `\`\`\`\n${marker}\n\`\`\``,
      `${marker} trailing`
    ]) {
      expect(
        plan(doc).items.some(item => item.kind === 'meeting'),
        doc
      ).toBe(false);
    }
  });
});

describe('planLivePreview: code copy button', () => {
  function copyItems(doc: string) {
    return planLivePreview(
      EditorState.create({
        doc,
        extensions: [
          EditorState.lineSeparator.of('\n'),
          markdown({
            base: markdownLanguage,
            codeLanguages: resolveCodeLanguage
          })
        ]
      }),
      []
    ).filter(item => item.kind === 'code-copy');
  }

  it('anchors one copy item at the end of the opening fence line', () => {
    const doc = 'Intro\n\n```ts title\nconst a = 1;\nconst b = 2;\n```\n';
    expect(copyItems(doc)).toEqual([
      {
        kind: 'code-copy',
        from: doc.indexOf('\nconst a'),
        language: 'ts',
        code: 'const a = 1;\nconst b = 2;'
      }
    ]);
  });

  it('copies only the body: no fence lines, no info string', () => {
    const [item] = copyItems('```\nplain\n```');
    expect(item).toMatchObject({ language: '', code: 'plain' });
  });

  it('copies an empty block as an empty string', () => {
    const [item] = copyItems('```rust\n```');
    expect(item).toMatchObject({ language: 'rust', code: '' });
  });

  it('gives every fenced block its own copy item', () => {
    expect(copyItems('```a\n1\n```\n\n```b\n2\n```')).toHaveLength(2);
  });
});

describe('planLivePreview: callouts', () => {
  const doc = '> [!callout blue pin]\n> Body **bold**\n> Second line';

  it('replaces the marker line with a header and keeps the body live', () => {
    const { state, items } = plan(doc);
    const header = items.filter(item => item.kind === 'callout-header');
    expect(header).toEqual([
      {
        kind: 'callout-header',
        from: 0,
        to: 21,
        marker: { color: 'blue', icon: 'pin' },
        source: '> [!callout blue pin]'
      }
    ]);
    // Body quote marks and bold markers are hidden as in any blockquote; the
    // marker line's `>` is replaced by the header, not hidden on its own.
    expect(hiddenText(state, items)).toEqual(['> ', '**', '**', '> ']);
    expect(
      items.filter(item => item.kind === 'line').map(item => item.className)
    ).toEqual([
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--first cm-lp-callout--header',
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--body',
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--body cm-lp-callout--last'
    ]);
  });

  it('keeps the header on the marker line even with the caret there', () => {
    const { items } = plan(doc, [{ from: 3, to: 3 }]);
    expect(items.filter(item => item.kind === 'callout-header')).toHaveLength(
      1
    );
    expect(
      items.filter(item => item.kind === 'line').map(item => item.className)
    ).toEqual([
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--first cm-lp-callout--header',
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--body',
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--body cm-lp-callout--last'
    ]);
  });

  it('collapses to one row when the body text is deleted', () => {
    const { items } = plan('> [!callout blue pin]\n> ');
    expect(
      items.filter(item => item.kind === 'line').map(item => item.className)
    ).toEqual([
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--first cm-lp-callout--last cm-lp-callout--header cm-lp-callout--solo',
      'cm-lp-callout cm-lp-callout--blue cm-lp-callout--blank cm-lp-callout--last'
    ]);
  });

  it('keeps a callout without body lines as a solo header in flow', () => {
    const { items } = plan('> [!callout gray info]');
    expect(
      items.filter(item => item.kind === 'line').map(item => item.className)
    ).toEqual([
      'cm-lp-callout cm-lp-callout--gray cm-lp-callout--first cm-lp-callout--last cm-lp-callout--header cm-lp-callout--solo'
    ]);
  });

  it('hides the quote marks of body lines even when the caret is in them', () => {
    // The caret is on the last body line: its quote mark stays hidden.
    const { state, items } = plan(doc, [{ from: 40, to: 40 }]);
    expect(hiddenText(state, items)).toEqual(['> ', '**', '**', '> ']);
  });

  it('never reveals the body as a whole', () => {
    const { items } = plan(doc, [{ from: 30, to: 30 }]);
    expect(items.some(item => item.kind === 'callout-header')).toBe(true);
  });

  it('keeps an ordinary blockquote as a quote', () => {
    const { items } = plan('> plain quote');
    expect(items.some(item => item.kind === 'callout-header')).toBe(false);
    expect(
      items.some(
        item => item.kind === 'line' && item.className === 'cm-lp-quote'
      )
    ).toBe(true);
  });
});

describe('planLivePreview: reveal spans (active find match)', () => {
  function planWithReveal(doc: string, reveal: SelectionSpan[]) {
    const state = stateOf(doc);
    return { state, items: planLivePreview(state, [], undefined, reveal) };
  }

  it('reveals hidden syntax on the line of the span while unfocused', () => {
    const doc = 'See [docs](https://example.com/guide) now\n\n**bold** line';
    const urlFrom = doc.indexOf('guide');
    const { state, items } = planWithReveal(doc, [
      { from: urlFrom, to: urlFrom + 5 }
    ]);
    // The link line shows its source; the other line stays rendered.
    expect(hiddenText(state, items)).toEqual(['**', '**']);
  });

  it('shows the source of an image line the span falls on', () => {
    const doc = `Intro\n![a cat](autumn-image://${IMAGE_ID})\nEnd`;
    const altFrom = doc.indexOf('cat');
    const { items } = planWithReveal(doc, [{ from: altFrom, to: altFrom + 3 }]);
    expect(items.find(item => item.kind === 'image')).toMatchObject({
      placement: IMAGE_PLACEMENTS.afterLine
    });
  });

  it('shows a table as source while the span is in it, unlike a caret', () => {
    const doc = 'Intro\n\n| A | B |\n| --- | --- |\n| found | 2 |\n\nEnd';
    const cellFrom = doc.indexOf('found');
    const span = { from: cellFrom, to: cellFrom + 5 };
    const revealed = planWithReveal(doc, [span]).items;
    expect(revealed.some(item => item.kind === 'table')).toBe(false);
    expect(
      revealed.filter(
        item => item.kind === 'line' && item.className === 'cm-lp-table-source'
      )
    ).toHaveLength(3);
    // The same range as a selection keeps the table rendered.
    expect(plan(doc, [span]).items.some(item => item.kind === 'table')).toBe(
      true
    );
    // A span elsewhere leaves the table alone.
    const intro = planWithReveal(doc, [{ from: 0, to: 5 }]).items;
    expect(intro.some(item => item.kind === 'table')).toBe(true);
  });
});
