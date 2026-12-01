import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TABLE_STYLE,
  cellTint,
  fitTableStyle,
  formatTableStyleComment,
  hasTintsOutside,
  isDefaultTableStyle,
  parseTableStyleComment,
  sameTableStyle,
  tintEntries,
  tintsByIndex
} from './table-style';
import type { TableStyle } from './table-style';

const FULL: TableStyle = {
  headerRow: false,
  headerColumn: true,
  rowTints: [
    { index: 2, color: 'blue' },
    { index: 4, color: 'red' }
  ],
  columnTints: [{ index: 0, color: 'gray' }]
};

describe('parseTableStyleComment', () => {
  it('reads every setting', () => {
    expect(
      parseTableStyleComment(
        '<!-- table-style: header-row=off header-column=on row-colors=2:blue,4:red column-colors=0:gray -->'
      )
    ).toEqual(FULL);
  });

  it.each([
    // Spacing, letter case and order are free; indices are sorted.
    '<!--table-style:column-colors = 0 : gray  row-colors=4:red, 2:blue header-column=ON header-row=Off-->',
    '<!-- TABLE-STYLE: header-row=off\theader-column=on row-colors=4:red,2:blue column-colors=0:gray -->  '
  ])('reads leniently: %s', line => {
    expect(parseTableStyleComment(line)).toEqual(FULL);
  });

  it('reads a single setting, the rest defaults', () => {
    expect(
      parseTableStyleComment('<!-- table-style: header-row=on -->')
    ).toEqual(DEFAULT_TABLE_STYLE);
    expect(
      parseTableStyleComment('<!-- table-style: column-colors=9999:teal -->')
    ).toEqual({
      ...DEFAULT_TABLE_STYLE,
      columnTints: [{ index: 9999, color: 'teal' }]
    });
  });

  it.each([
    '<!-- table-style: -->',
    '<!-- table-style: header-row -->',
    '<!-- table-style: header-row= -->',
    '<!-- table-style: header-row=maybe -->',
    '<!-- table-style: header-row=on header-row=off -->',
    '<!-- table-style: zebra=on -->',
    '<!-- table-style: row-colors= -->',
    '<!-- table-style: row-colors=1:magenta -->',
    '<!-- table-style: row-colors=1:blue,1:red -->',
    '<!-- table-style: row-colors=01:blue -->',
    '<!-- table-style: row-colors=10000:blue -->',
    '<!-- table-style: row-colors=-1:blue -->',
    '<!-- table-style: row-colors=1:blue,,2:red -->',
    '<!-- table-style: row-colors=blue -->',
    '<!-- table-styles: header-row=off -->',
    ' <!-- table-style: header-row=off -->',
    '<!-- table-style: header-row=off --> text',
    '<!-- table-widths: 120 -->',
    'table-style: header-row=off'
  ])('rejects %s', line => {
    expect(parseTableStyleComment(line)).toBeNull();
  });
});

describe('formatTableStyleComment', () => {
  it('writes the settings that differ from the defaults, in order', () => {
    expect(formatTableStyleComment(FULL)).toBe(
      '<!-- table-style: header-row=off header-column=on row-colors=2:blue,4:red column-colors=0:gray -->'
    );
    expect(
      formatTableStyleComment({ ...DEFAULT_TABLE_STYLE, headerColumn: true })
    ).toBe('<!-- table-style: header-column=on -->');
  });

  it('writes nothing for the default style', () => {
    expect(formatTableStyleComment(DEFAULT_TABLE_STYLE)).toBe('');
    expect(isDefaultTableStyle(DEFAULT_TABLE_STYLE)).toBe(true);
    expect(isDefaultTableStyle(FULL)).toBe(false);
  });

  it('round-trips through the parser', () => {
    const line = formatTableStyleComment(FULL);
    const parsed = parseTableStyleComment(line);
    expect(parsed && sameTableStyle(parsed, FULL)).toBe(true);
  });
});

describe('fitting a style to a table', () => {
  it('drops tints past the rows and columns', () => {
    const style = parseTableStyleComment(
      '<!-- table-style: row-colors=1:blue,7:red column-colors=0:gray,3:teal -->'
    );
    expect(style).not.toBeNull();
    if (!style) {
      return;
    }
    expect(hasTintsOutside(style, 3, 2)).toBe(true);
    expect(hasTintsOutside(style, 8, 4)).toBe(false);
    expect(fitTableStyle(style, 3, 2)).toEqual({
      ...DEFAULT_TABLE_STYLE,
      rowTints: [{ index: 1, color: 'blue' }],
      columnTints: [{ index: 0, color: 'gray' }]
    });
  });

  it('turns entries into one tint per row or column, and back', () => {
    const tints = tintsByIndex(FULL.rowTints, 5);
    expect(tints).toEqual([null, null, 'blue', null, 'red']);
    expect(tintEntries(tints)).toEqual(FULL.rowTints);
    expect(tintsByIndex(FULL.rowTints, 3)).toEqual([null, null, 'blue']);
  });

  it('gives a cell its row tint over its column tint', () => {
    expect(cellTint('blue', 'gray')).toBe('blue');
    expect(cellTint(null, 'gray')).toBe('gray');
    expect(cellTint(null, null)).toBeNull();
  });
});
