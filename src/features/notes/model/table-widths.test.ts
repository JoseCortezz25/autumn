import { describe, expect, it } from 'vitest';
import {
  clampTableColumnWidth,
  fitTableWidths,
  fitTableWidthsToSpace,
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

describe('fitTableWidthsToSpace (Fit to width)', () => {
  const sum = (widths: number[]) => widths.reduce((a, b) => a + b, 0);

  it('fills the space exactly, in proportion to the rendered widths', () => {
    const widths = fitTableWidthsToSpace([100, 200, 100], 700);
    expect(widths).toEqual([175, 350, 175]);
    expect(sum(widths)).toBe(700);
  });

  it('rounds to whole pixels without losing any', () => {
    const widths = fitTableWidthsToSpace([100, 100, 100], 701);
    expect(sum(widths)).toBe(701);
    expect(widths.every(width => Number.isInteger(width))).toBe(true);
    expect(widths).toEqual([234, 234, 233]);
  });

  it('keeps every column at least at the minimum', () => {
    expect(fitTableWidthsToSpace([10, 1000], 400)).toEqual([48, 352]);
  });

  it('gives every column the minimum when the space is too narrow', () => {
    expect(fitTableWidthsToSpace([100, 100, 100], 100)).toEqual([48, 48, 48]);
  });

  it('shares the space equally among columns that have no width', () => {
    expect(fitTableWidthsToSpace([0, 0], 300)).toEqual([150, 150]);
    expect(fitTableWidthsToSpace([], 300)).toEqual([]);
  });
});
