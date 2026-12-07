import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import {
  HIGHLIGHT_COLOR_ORDER,
  colorSpanStyleOf,
  colorSpanTag,
  highlightColorOf,
  highlightSyntax,
  highlightTag,
  isHighlightColor,
  textColorTag
} from './highlight-syntax';
import type { ColorSpanStyle } from './highlight-syntax';

function stateOf(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      markdown({ base: markdownLanguage, extensions: [highlightSyntax] })
    ]
  });
}

interface ParsedHighlight {
  text: string;
  color: string;
  style: ColorSpanStyle;
  children: string[];
}

function highlightsOf(doc: string): ParsedHighlight[] {
  const state = stateOf(doc);
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  const found: ParsedHighlight[] = [];
  tree?.iterate({
    enter: ref => {
      if (ref.name !== 'Highlight') {
        return undefined;
      }
      const node = ref.node;
      const children: string[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        children.push(`${child.name}:${state.sliceDoc(child.from, child.to)}`);
      }
      found.push({
        text: state.sliceDoc(node.from, node.to),
        color: highlightColorOf(node, (from, to) => state.sliceDoc(from, to)),
        style: colorSpanStyleOf(node, (from, to) => state.sliceDoc(from, to)),
        children
      });
      return undefined;
    }
  });
  return found;
}

describe('highlightSyntax', () => {
  it('parses a default highlight with its marks', () => {
    expect(highlightsOf('a ==marked== b')).toMatchObject([
      {
        text: '==marked==',
        color: 'yellow',
        children: ['HighlightMark:==', 'HighlightMark:==']
      }
    ]);
  });

  it('parses a known color tag as its own node', () => {
    expect(highlightsOf('=={green}go== and =={purple}x==')).toMatchObject([
      {
        text: '=={green}go==',
        color: 'green',
        children: [
          'HighlightMark:==',
          'HighlightColor:{green}',
          'HighlightMark:=='
        ]
      },
      {
        text: '=={purple}x==',
        color: 'purple',
        children: [
          'HighlightMark:==',
          'HighlightColor:{purple}',
          'HighlightMark:=='
        ]
      }
    ]);
  });

  it('keeps an unknown color name as highlighted text in the default color', () => {
    expect(highlightsOf('=={magenta}text==')).toMatchObject([
      {
        text: '=={magenta}text==',
        color: 'yellow',
        children: ['HighlightMark:==', 'HighlightMark:==']
      }
    ]);
  });

  it('nests other inline syntax', () => {
    const [highlight] = highlightsOf('==a **bold** b==');
    expect(highlight?.children).toEqual([
      'HighlightMark:==',
      'StrongEmphasis:**bold**',
      'HighlightMark:=='
    ]);
  });

  it('never parses inside code, across spaces, or with triple equals', () => {
    expect(highlightsOf('`==code==`')).toEqual([]);
    expect(highlightsOf('```\n==fenced==\n```')).toEqual([]);
    expect(highlightsOf('a == b == c')).toEqual([]);
    expect(highlightsOf('===x===')).toEqual([]);
    expect(highlightsOf('==unclosed')).toEqual([]);
  });

  it('writes no tag for the default color', () => {
    expect(highlightTag('yellow')).toBe('');
    expect(highlightTag('blue')).toBe('{blue}');
    expect(isHighlightColor('pink')).toBe(true);
    expect(isHighlightColor('magenta')).toBe(false);
  });

  it('parses every palette color, in rainbow order ending in gray', () => {
    expect(HIGHLIGHT_COLOR_ORDER).toEqual([
      'yellow',
      'orange',
      'red',
      'pink',
      'purple',
      'blue',
      'teal',
      'green',
      'gray'
    ]);
    for (const color of HIGHLIGHT_COLOR_ORDER) {
      expect(highlightsOf(`=={${color}}x==`)[0]?.color).toBe(color);
    }
  });
});

describe('text color syntax', () => {
  it('parses a `{color:text}` tag as a TextColor node', () => {
    expect(highlightsOf('a =={red:text}budget line== b')).toEqual([
      {
        text: '=={red:text}budget line==',
        color: 'yellow',
        style: { kind: 'text', color: 'red' },
        children: [
          'HighlightMark:==',
          'TextColor:{red:text}',
          'HighlightMark:=='
        ]
      }
    ]);
  });

  it('reads a background tag as a highlight style', () => {
    expect(highlightsOf('=={green}g== ==y==').map(h => h.style)).toEqual([
      { kind: 'highlight', color: 'green' },
      { kind: 'highlight', color: 'yellow' }
    ]);
  });

  it('keeps an unknown text color as a tag of uncolored text', () => {
    expect(highlightsOf('=={magenta:text}x==')).toMatchObject([
      {
        style: { kind: 'text', color: null },
        children: [
          'HighlightMark:==',
          'TextColor:{magenta:text}',
          'HighlightMark:=='
        ]
      }
    ]);
  });

  it('does not take uppercase, long or malformed names as a tag', () => {
    for (const doc of [
      '=={Red:text}x==',
      '=={averyveryverylongname:text}x==',
      '=={red:txt}x==',
      '=={red:text x==y=='
    ]) {
      expect(
        highlightsOf(doc).every(h => h.style.kind === 'highlight'),
        doc
      ).toBe(true);
    }
  });

  it('keeps the delimiters literal in code', () => {
    expect(highlightsOf('`=={red:text}x==`')).toEqual([]);
    expect(highlightsOf('```\n=={red:text}x==\n```')).toEqual([]);
  });

  it('parses every palette color as a text color', () => {
    for (const color of HIGHLIGHT_COLOR_ORDER) {
      expect(highlightsOf(`=={${color}:text}x==`)[0]?.style).toEqual({
        kind: 'text',
        color
      });
    }
  });

  it('writes tags for each style', () => {
    expect(textColorTag('red')).toBe('{red:text}');
    expect(colorSpanTag({ kind: 'text', color: 'yellow' })).toBe(
      '{yellow:text}'
    );
    expect(colorSpanTag({ kind: 'highlight', color: 'yellow' })).toBe('');
    expect(colorSpanTag({ kind: 'highlight', color: 'blue' })).toBe('{blue}');
  });
});
