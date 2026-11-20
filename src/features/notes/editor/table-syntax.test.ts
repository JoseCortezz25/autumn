import { describe, expect, it } from 'vitest';
import { markdownLanguage } from '@codemirror/lang-markdown';
import type { MarkdownParser } from '@lezer/markdown';
import { tableEndSyntax } from './table-syntax';

const parser = (markdownLanguage.parser as MarkdownParser).configure([
  tableEndSyntax
]);

function topLevelNodes(doc: string): string[] {
  const names: string[] = [];
  const cursor = parser.parse(doc).cursor();
  cursor.firstChild();
  do {
    names.push(cursor.name);
  } while (cursor.nextSibling());
  return names;
}

function tableRowCount(doc: string): number {
  let count = 0;
  parser.parse(doc).iterate({
    enter: (node: { name: string }) => {
      if (node.name === 'TableRow') {
        count += 1;
      }
    }
  });
  return count;
}

describe('tableEndSyntax', () => {
  it('ends the table at a line without a pipe', () => {
    const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |\ntext\n**bold**\n- item';
    expect(tableRowCount(doc)).toBe(1);
    expect(topLevelNodes(doc)).toEqual(['Table', 'Paragraph', 'BulletList']);
  });

  it('keeps rows that contain a pipe', () => {
    const doc = '| A | B |\n| --- | --- |\n| 1 | 2 |\n3 | 4\n|  |  |';
    expect(tableRowCount(doc)).toBe(3);
  });

  it('leaves a plain paragraph untouched', () => {
    expect(topLevelNodes('one line\nnext line')).toEqual(['Paragraph']);
  });

  it('leaves a pipe paragraph that is not a table untouched', () => {
    expect(topLevelNodes('a | b\nplain text')).toEqual(['Paragraph']);
  });
});
