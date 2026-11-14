import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { UNDERLINE_NODES, underlineSyntax } from './underline-syntax';

function stateOf(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      markdown({ base: markdownLanguage, extensions: [underlineSyntax] })
    ]
  });
}

interface ParsedUnderline {
  text: string;
  children: string[];
}

function underlinesOf(doc: string): ParsedUnderline[] {
  const state = stateOf(doc);
  const tree = ensureSyntaxTree(state, state.doc.length, 5000);
  const found: ParsedUnderline[] = [];
  tree?.iterate({
    enter: ref => {
      if (ref.name !== UNDERLINE_NODES.underline) {
        return;
      }
      const children: string[] = [];
      for (let child = ref.node.firstChild; child; child = child.nextSibling) {
        children.push(`${child.name}:${state.sliceDoc(child.from, child.to)}`);
      }
      found.push({ text: state.sliceDoc(ref.from, ref.to), children });
    }
  });
  return found;
}

describe('underlineSyntax', () => {
  it('parses `++text++` with its two marks', () => {
    expect(underlinesOf('a ++under++ b')).toEqual([
      {
        text: '++under++',
        children: ['UnderlineMark:++', 'UnderlineMark:++']
      }
    ]);
  });

  it('nests other inline syntax', () => {
    const [underline] = underlinesOf('++a **bold** b++');
    expect(underline?.children).toEqual([
      'UnderlineMark:++',
      'StrongEmphasis:**bold**',
      'UnderlineMark:++'
    ]);
  });

  it('never parses inside code, across spaces, or with triple plus', () => {
    expect(underlinesOf('`++code++`')).toEqual([]);
    expect(underlinesOf('```\n++fenced++\n```')).toEqual([]);
    expect(underlinesOf('a ++ b ++ c')).toEqual([]);
    expect(underlinesOf('+++x+++')).toEqual([]);
    expect(underlinesOf('++unclosed')).toEqual([]);
  });

  it('leaves `C++` and `i++` literal', () => {
    expect(underlinesOf('C++ and D++ are languages')).toEqual([]);
    expect(underlinesOf('i++; j++;')).toEqual([]);
  });

  it('keeps list markers working', () => {
    expect(underlinesOf('+ item ++x++')).toEqual([
      { text: '++x++', children: ['UnderlineMark:++', 'UnderlineMark:++'] }
    ]);
  });
});
