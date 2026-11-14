import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import {
  HIGHLIGHT_COLOR_ORDER,
  highlightColorOf,
  highlightSyntax,
  highlightTag,
  isHighlightColor
} from './highlight-syntax';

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
        children
      });
      return undefined;
    }
  });
  return found;
}

describe('highlightSyntax', () => {
  it('parses a default highlight with its marks', () => {
    expect(highlightsOf('a ==marked== b')).toEqual([
      {
        text: '==marked==',
        color: 'yellow',
        children: ['HighlightMark:==', 'HighlightMark:==']
      }
    ]);
  });

  it('parses a known color tag as its own node', () => {
    expect(highlightsOf('=={green}go== and =={purple}x==')).toEqual([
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
    expect(highlightsOf('=={magenta}text==')).toEqual([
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
