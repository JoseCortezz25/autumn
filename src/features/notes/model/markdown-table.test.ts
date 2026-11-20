import { describe, expect, it } from 'vitest';
import {
  appendEmptyRow,
  escapeTableCell,
  parseAlignment,
  replaceCellText,
  serializeMarkdownTable,
  splitTableRow,
  unescapeTableCell
} from './markdown-table';
import type { MarkdownTable } from './markdown-table';

/** Reads serialized source back into plain cells, the way the live preview does. */
function parseBack(source: string): MarkdownTable {
  const [headerLine, delimiterLine, ...rowLines] = source.split('\n');
  return {
    header: splitTableRow(headerLine).map(unescapeTableCell),
    alignments: splitTableRow(delimiterLine).map(parseAlignment),
    rows: rowLines.map(line => splitTableRow(line).map(unescapeTableCell))
  };
}

const SAMPLE: MarkdownTable = {
  header: ['Name', 'Count', 'Note'],
  alignments: ['left', 'center', 'right'],
  rows: [
    ['apples', '3', 'red'],
    ['pears', '12', 'green']
  ]
};

describe('serializeMarkdownTable', () => {
  it('writes header, delimiter with alignments, and rows', () => {
    expect(serializeMarkdownTable(SAMPLE)).toBe(
      [
        '| Name | Count | Note |',
        '| :--- | :---: | ---: |',
        '| apples | 3 | red |',
        '| pears | 12 | green |'
      ].join('\n')
    );
  });

  it('uses a plain dash delimiter when no alignment is set', () => {
    const table: MarkdownTable = {
      header: ['A'],
      alignments: [null],
      rows: [['1']]
    };
    expect(serializeMarkdownTable(table)).toBe('| A |\n| --- |\n| 1 |');
  });

  it('escapes pipes inside cell text as \\|', () => {
    const table: MarkdownTable = {
      header: ['Expr'],
      alignments: [null],
      rows: [['a | b']]
    };
    const source = serializeMarkdownTable(table);
    expect(source.split('\n')[2]).toBe('| a \\| b |');
  });

  it('pads short rows and drops extra cells beyond the header', () => {
    const table: MarkdownTable = {
      header: ['A', 'B'],
      alignments: [null, null],
      rows: [['1'], ['2', '3', '4']]
    };
    const lines = serializeMarkdownTable(table).split('\n');
    expect(lines[2]).toBe('| 1 |  |');
    expect(lines[3]).toBe('| 2 | 3 |');
  });

  it('round-trips through the parser, including escaped pipes', () => {
    const table: MarkdownTable = {
      header: ['Name', 'Formula'],
      alignments: ['center', null],
      rows: [
        ['or', 'a | b'],
        ['backslash', 'c\\d']
      ]
    };
    expect(parseBack(serializeMarkdownTable(table))).toEqual(table);
  });
});

describe('escapeTableCell / unescapeTableCell', () => {
  it('escapes every pipe and flattens line breaks', () => {
    expect(escapeTableCell('a|b\nc')).toBe('a\\|b c');
  });

  it('turns escaped pipes back into plain pipes', () => {
    expect(unescapeTableCell('a\\|b')).toBe('a|b');
  });
});

describe('replaceCellText', () => {
  it('replaces one body cell and keeps the rest', () => {
    const next = replaceCellText(SAMPLE, 2, 1, '99');
    expect(next.rows[1]).toEqual(['pears', '99', 'green']);
    expect(next.rows[0]).toEqual(SAMPLE.rows[0]);
    expect(next.header).toEqual(SAMPLE.header);
  });

  it('treats row 0 as the header', () => {
    const next = replaceCellText(SAMPLE, 0, 0, 'Fruit');
    expect(next.header[0]).toBe('Fruit');
    expect(next.rows).toEqual(SAMPLE.rows);
  });

  it('does not mutate the input table', () => {
    replaceCellText(SAMPLE, 1, 0, 'x');
    expect(SAMPLE.rows[0][0]).toBe('apples');
  });

  it('ignores out-of-range coordinates', () => {
    expect(replaceCellText(SAMPLE, 9, 0, 'x')).toEqual(SAMPLE);
    expect(replaceCellText(SAMPLE, 1, 9, 'x')).toEqual(SAMPLE);
  });
});

describe('appendEmptyRow', () => {
  it('adds one empty cell per column at the end', () => {
    const table: MarkdownTable = {
      header: ['A', 'B'],
      rows: [['1', '2']],
      alignments: [null, null]
    };
    expect(appendEmptyRow(table).rows).toEqual([
      ['1', '2'],
      ['', '']
    ]);
    expect(serializeMarkdownTable(appendEmptyRow(table))).toBe(
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |'
    );
  });
});
