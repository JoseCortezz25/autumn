import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { highlightSyntax } from '../../editor/highlight-syntax';
import { underlineSyntax } from '../../editor/underline-syntax';
import {
  BLOCK_FEATURES,
  BLOCK_KINDS,
  joinSegments,
  segmentMarkdown
} from './markdown-segmenter';
import type { SegmentedMarkdown } from './markdown-segmenter';
import { noteMarkdownParser } from './note-markdown-parser';
import { LINE_ENDINGS } from './line-endings';
import { createRandom, randomMarkdown } from './random-markdown';
import { markdownFixtures } from './markdown-fixtures';

function kindsOf(source: string): string[] {
  return segmentMarkdown(source).blocks.map(block => block.kind);
}

function sourcesOf(source: string): string[] {
  return segmentMarkdown(source).blocks.map(block => block.source);
}

function featuresOf(source: string): ReadonlyArray<string> {
  const { blocks } = segmentMarkdown(source);
  expect(blocks).toHaveLength(1);
  return blocks[0].features;
}

/** Structural invariants every segmentation must hold. */
function expectWellFormed(source: string, segmented: SegmentedMarkdown): void {
  expect(joinSegments(segmented)).toBe(source);
  const { blocks, separators, leading, trailing } = segmented;
  expect(separators).toHaveLength(Math.max(0, blocks.length - 1));
  expect(leading).toMatch(/^[ \t\r\n]*$/);
  if (blocks.length > 0) {
    expect(trailing).toMatch(/^[ \t\r\n]*$/);
  }
  for (const separator of separators) {
    expect(separator).toMatch(/^[ \t\r\n]*\n[ \t\r\n]*$/);
  }
  for (const block of blocks) {
    expect(source.slice(block.from, block.to)).toBe(block.source);
    expect(block.from === 0 || source[block.from - 1] === '\n').toBe(true);
    const lines = block.source.split('\n');
    expect(lines[0].trim()).not.toBe('');
    expect(lines[lines.length - 1].replace(/\r$/, '').trim()).not.toBe('');
    expect(block.source.endsWith('\n')).toBe(false);
  }
}

/** Top-level node names and ranges, as CodeMirror's Markdown language sees them. */
function codeMirrorTopLevel(source: string): string[] {
  const state = EditorState.create({
    doc: source,
    extensions: [
      EditorState.lineSeparator.of('\n'),
      markdown({
        base: markdownLanguage,
        extensions: [highlightSyntax, underlineSyntax]
      })
    ]
  });
  const tree = ensureSyntaxTree(state, state.doc.length, 5000);
  const found: string[] = [];
  for (let node = tree?.topNode.firstChild; node; node = node.nextSibling) {
    found.push(`${node.name}@${node.from}-${node.to}`);
  }
  return found;
}

function parserTopLevel(source: string): string[] {
  const found: string[] = [];
  const top = noteMarkdownParser.parse(source).topNode;
  for (let node = top.firstChild; node; node = node.nextSibling) {
    found.push(`${node.name}@${node.from}-${node.to}`);
  }
  return found;
}

describe('segmentMarkdown — block kinds', () => {
  it('classifies every top-level construct of the note dialect', () => {
    const uuid = '3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f';
    const source = [
      'Paragraph',
      '# Heading',
      'Setext\n===',
      '- bullet',
      '1. ordered',
      '> quote',
      '> [!callout blue lightbulb]\n> body',
      '```js\ncode\n```',
      '    indented code',
      `\`\`\`notacion-database\n${uuid}\n\`\`\``,
      '| a | b |\n| - | - |\n| 1 | 2 |',
      '---',
      '[TOC]',
      `![one](notacion-image://${uuid})`,
      `![a](notacion-image://${uuid}) ![b](notacion-image://${uuid})`,
      '<div>\nhtml\n</div>',
      '[label]: https://example.com'
    ].join('\n\n');
    expect(kindsOf(source)).toEqual([
      BLOCK_KINDS.paragraph,
      BLOCK_KINDS.heading,
      BLOCK_KINDS.setextHeading,
      BLOCK_KINDS.bulletList,
      BLOCK_KINDS.orderedList,
      BLOCK_KINDS.blockquote,
      BLOCK_KINDS.callout,
      BLOCK_KINDS.fencedCode,
      BLOCK_KINDS.indentedCode,
      BLOCK_KINDS.database,
      BLOCK_KINDS.table,
      BLOCK_KINDS.horizontalRule,
      BLOCK_KINDS.tableOfContents,
      BLOCK_KINDS.image,
      BLOCK_KINDS.imageRow,
      BLOCK_KINDS.html,
      BLOCK_KINDS.linkReference
    ]);
  });

  it('keeps a malformed database fence as a code block', () => {
    expect(kindsOf('```notacion-database\nnot-a-uuid\n```')).toEqual([
      BLOCK_KINDS.fencedCode
    ]);
  });

  it('only treats a one-line paragraph of images as an image block', () => {
    const image = '![a](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)';
    expect(kindsOf(`${image} text`)).toEqual([BLOCK_KINDS.paragraph]);
    expect(kindsOf(`${image}\n${image}`)).toEqual([BLOCK_KINDS.paragraph]);
    expect(kindsOf('![no url]()')).toEqual([BLOCK_KINDS.paragraph]);
  });

  it('splits lists where the marker changes, like the live preview', () => {
    expect(sourcesOf('- a\n* b\n+ c\n1. d\n2) e')).toEqual([
      '- a',
      '* b',
      '+ c',
      '1. d',
      '2) e'
    ]);
  });

  it('keeps setext headings and front matter as the parser reads them', () => {
    expect(kindsOf('---\ntitle: x\n---\n\nBody')).toEqual([
      BLOCK_KINDS.horizontalRule,
      BLOCK_KINDS.setextHeading,
      BLOCK_KINDS.paragraph
    ]);
  });
});

describe('segmentMarkdown — features', () => {
  it('lists the inline constructs of a block in a stable order', () => {
    expect(
      featuresOf(
        '*em* **strong** ~~del~~ ==mark== ++under++ `code` [l](u) <https://a.b> https://c.d ![i](notacion-image://x) [[Note]]'
      )
    ).toEqual([
      BLOCK_FEATURES.emphasis,
      BLOCK_FEATURES.strong,
      BLOCK_FEATURES.strikethrough,
      BLOCK_FEATURES.highlight,
      BLOCK_FEATURES.underline,
      BLOCK_FEATURES.inlineCode,
      BLOCK_FEATURES.link,
      BLOCK_FEATURES.autolink,
      BLOCK_FEATURES.bareUrl,
      BLOCK_FEATURES.image,
      BLOCK_FEATURES.wikilink
    ]);
    expect(
      featuresOf('a  \nb\\\nc \\* &amp; <b>x</b> ~sub~ ^sup^ :smile:')
    ).toEqual([
      BLOCK_FEATURES.hardBreak,
      BLOCK_FEATURES.escape,
      BLOCK_FEATURES.entity,
      BLOCK_FEATURES.inlineHtml,
      BLOCK_FEATURES.subscript,
      BLOCK_FEATURES.superscript,
      BLOCK_FEATURES.emojiShortcode
    ]);
  });

  it('flags reference links only when the label is defined', () => {
    const { blocks } = segmentMarkdown(
      '[a][Ref] and [ref][] and [ref]\n\n[undefined] text\n\n[REF]: https://example.com'
    );
    expect(blocks[0].features).toEqual([BLOCK_FEATURES.referenceLink]);
    expect(blocks[1].features).toEqual([]);
    expect(blocks[2].features).toEqual([]);
  });

  it('flags tasks, mixed task lists and nesting', () => {
    expect(featuresOf('- [ ] a\n- [x] b')).toEqual([BLOCK_FEATURES.task]);
    expect(featuresOf('1. [ ] a\n2. b')).toEqual([
      BLOCK_FEATURES.task,
      BLOCK_FEATURES.mixedTaskList
    ]);
    expect(featuresOf('> - [ ] a\n> - b')).toEqual([
      BLOCK_FEATURES.task,
      BLOCK_FEATURES.mixedTaskList
    ]);
    expect(featuresOf('- a\n  - [ ] b')).toEqual([
      BLOCK_FEATURES.task,
      BLOCK_FEATURES.nestedList
    ]);
  });

  it('splits mixed bullet and task lists into contiguous runs', () => {
    const tight = segmentMarkdown('- [ ] a\n- b');
    expect(tight.blocks.map(block => block.source)).toEqual(['- [ ] a', '- b']);
    expect(tight.separators).toEqual(['\n']);
    expect(tight.blocks.map(block => block.features)).toEqual([
      [BLOCK_FEATURES.task],
      []
    ]);
    expectWellFormed('- [ ] a\n- b', tight);

    const alternating = '- [ ] a\n- b\n- [ ] c';
    const alternatingSegmented = segmentMarkdown(alternating);
    expect(alternatingSegmented.blocks.map(block => block.source)).toEqual([
      '- [ ] a',
      '- b',
      '- [ ] c'
    ]);
    expect(alternatingSegmented.separators).toEqual(['\n', '\n']);
    expectWellFormed(alternating, alternatingSegmented);

    const loose = '- [ ] a\n\n- [ ] b\n\n- c';
    const looseSegmented = segmentMarkdown(loose);
    expect(looseSegmented.blocks.map(block => block.source)).toEqual([
      '- [ ] a\n\n- [ ] b',
      '- c'
    ]);
    expect(looseSegmented.separators).toEqual(['\n\n']);
    expectWellFormed(loose, looseSegmented);

    const multiBlank = '- [ ] a\n- [ ] b\n  - [ ] c\n\n\n\n- d';
    const multiBlankSegmented = segmentMarkdown(multiBlank);
    expect(multiBlankSegmented.blocks.map(block => block.source)).toEqual([
      '- [ ] a\n- [ ] b\n  - [ ] c',
      '- d'
    ]);
    expect(multiBlankSegmented.separators).toEqual(['\n\n\n\n']);
    expectWellFormed(multiBlank, multiBlankSegmented);

    const indented = ' - [ ] a\n - b';
    const indentedSegmented = segmentMarkdown(indented);
    expect(indentedSegmented.blocks.map(block => block.source)).toEqual([
      ' - [ ] a',
      ' - b'
    ]);
    expect(indentedSegmented.separators).toEqual(['\n']);
    expectWellFormed(indented, indentedSegmented);

    const crlfBlank = '- [ ] a\r\n   \r\n- b';
    const crlfBlankSegmented = segmentMarkdown(crlfBlank);
    expect(crlfBlankSegmented.blocks.map(block => block.source)).toEqual([
      '- [ ] a',
      '- b'
    ]);
    expect(crlfBlankSegmented.separators).toEqual(['\r\n   \r\n']);
    expectWellFormed(crlfBlank, crlfBlankSegmented);

    const ordered = '1. [ ] a\n2. b';
    const orderedSegmented = segmentMarkdown(ordered);
    expect(orderedSegmented.blocks.map(block => block.source)).toEqual([
      ordered
    ]);
    expect(orderedSegmented.separators).toEqual([]);
    expectWellFormed(ordered, orderedSegmented);
  });

  it('flags a [TOC] line that is not a whole block, outside code', () => {
    expect(featuresOf('Text\n[TOC]\nmore')).toEqual([BLOCK_FEATURES.tocLine]);
    expect(featuresOf('```\n[TOC]\n```')).toEqual([]);
    expect(featuresOf('[TOC]')).toEqual([]);
  });

  it('ignores wikilinks inside code fences', () => {
    expect(featuresOf('```\n[[Not a link]]\n```')).toEqual([]);
  });
});

describe('segmentMarkdown — separators and edges', () => {
  it('keeps blank lines and whitespace-only lines in the separators', () => {
    const source = '\n\n# H\n \t\n\npara  \n\n\n';
    const segmented = segmentMarkdown(source);
    expect(segmented.leading).toBe('\n\n');
    expect(segmented.blocks.map(block => block.source)).toEqual([
      '# H',
      'para  '
    ]);
    expect(segmented.separators).toEqual(['\n \t\n\n']);
    expect(segmented.trailing).toBe('\n\n\n');
    expectWellFormed(source, segmented);
  });

  it('keeps the \\r of CRLF line breaks out of the blocks', () => {
    const source = '# H\r\npara\r\nmore\r\n\r\n- a\r\n- b\r\n';
    const segmented = segmentMarkdown(source);
    expect(segmented.blocks.map(block => block.source)).toEqual([
      '# H',
      'para\r\nmore',
      '- a\r\n- b'
    ]);
    expect(segmented.separators).toEqual(['\r\n', '\r\n\r\n']);
    expect(segmented.trailing).toBe('\r\n');
    expect(segmented.lineEnding).toBe(LINE_ENDINGS.crlf);
    expectWellFormed(source, segmented);
  });

  it('moves the trailing blank lines of an unclosed fence after the block', () => {
    const source = 'x\n\n```js\ncode\n\n\n';
    const segmented = segmentMarkdown(source);
    expect(segmented.blocks.map(block => block.source)).toEqual([
      'x',
      '```js\ncode'
    ]);
    expect(segmented.trailing).toBe('\n\n\n');
    expectWellFormed(source, segmented);
  });

  it('puts a note without blocks in the trailing text', () => {
    for (const source of ['', '\n', '  \n\t\n', '\r\n\r\n']) {
      const segmented = segmentMarkdown(source);
      expect(segmented.blocks).toEqual([]);
      expect(segmented.leading).toBe('');
      expect(segmented.trailing).toBe(source);
      expectWellFormed(source, segmented);
    }
  });

  it('handles a byte order mark and a lone carriage return', () => {
    for (const source of ['﻿# Title\n', 'a\rb\n\nc\r', 'x\r']) {
      expectWellFormed(source, segmentMarkdown(source));
    }
  });
});

describe('segmentMarkdown — fixtures', () => {
  it.each(markdownFixtures())(
    'is lossless and well formed: %s',
    (_, source) => {
      expectWellFormed(source, segmentMarkdown(source));
    }
  );

  it.each(markdownFixtures())(
    'sees the same top-level blocks as the CodeMirror editor: %s',
    (_, source) => {
      expect(parserTopLevel(source)).toEqual(codeMirrorTopLevel(source));
    }
  );
});

describe('segmentMarkdown — generated notes', () => {
  it('is lossless and well formed for 500 random notes', () => {
    const random = createRandom(20261124);
    for (let run = 0; run < 500; run += 1) {
      const source = randomMarkdown(random);
      expectWellFormed(source, segmentMarkdown(source));
    }
  });
});
