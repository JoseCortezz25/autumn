import { describe, expect, it } from 'vitest';
import {
  clampTableColumnWidth,
  fitTableWidths,
  formatTableWidthsComment,
  isAutoTableWidths,
  parseTableWidthsComment,
  splitTableWidthsComment
} from './table-widths';

describe('parseTableWidthsComment', () => {
  it.each([
    ['<!-- table-widths: 160 240 120 -->', [160, 240, 120]],
    ['<!-- table-widths: auto 80 -->', [null, 80]],
    ['<!--table-widths:120   auto-->', [120, null]],
    ['<!-- table-widths: 9999 1 -->  ', [9999, 1]]
  ])('reads %s', (line, widths) => {
    expect(parseTableWidthsComment(line)).toEqual(widths);
  });

  it.each([
    '<!-- table-widths: -->',
    '<!-- table-widths: 0 -->',
    '<!-- table-widths: 10000 -->',
    '<!-- table-widths: 12px -->',
    '<!-- table-widths: 1.5 -->',
    '<!-- table-widths: Auto -->',
    '<!-- table-widths: 120, 80 -->',
    '<!-- table-width: 120 -->',
    ' <!-- table-widths: 120 -->',
    '<!-- table-widths: 120 --> text',
    '<!-- table-widths: 120\n80 -->'
  ])('refuses %s', line => {
    expect(parseTableWidthsComment(line)).toBeNull();
  });
});

describe('the rest of the helpers', () => {
  it('fits widths to the column count', () => {
    expect(fitTableWidths([1, 2, 3], 2)).toEqual([1, 2]);
    expect(fitTableWidths([1], 3)).toEqual([1, null, null]);
    expect(fitTableWidths(null, 2)).toEqual([null, null]);
  });

  it('writes the comment, none when every column is auto', () => {
    expect(formatTableWidthsComment([160, null, 120])).toBe(
      '<!-- table-widths: 160 auto 120 -->'
    );
    expect(formatTableWidthsComment([null, null])).toBe('');
    expect(isAutoTableWidths([null])).toBe(true);
    expect(isAutoTableWidths(null)).toBe(true);
  });

  it('clamps a dragged width', () => {
    expect(clampTableColumnWidth(10)).toBe(48);
    expect(clampTableColumnWidth(120.6)).toBe(121);
    expect(clampTableColumnWidth(20000)).toBe(9999);
  });

  it('splits the comment off a table block', () => {
    expect(
      splitTableWidthsComment('<!-- table-widths: 80 -->\n| a |\n| - |')
    ).toEqual({
      comment: '<!-- table-widths: 80 -->',
      widths: [80],
      table: '| a |\n| - |'
    });
    expect(splitTableWidthsComment('| a |\n| - |')).toEqual({
      comment: '',
      widths: null,
      table: '| a |\n| - |'
    });
  });
});
