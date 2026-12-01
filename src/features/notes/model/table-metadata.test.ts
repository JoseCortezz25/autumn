import { describe, expect, it } from 'vitest';
import {
  TABLE_METADATA_KINDS,
  splitTableMetadata,
  tableMetadataKind
} from './table-metadata';

const WIDTHS = '<!-- table-widths: 80 auto -->';
const STYLE = '<!-- table-style: header-column=on -->';
const TABLE = '| a | b |\n| - | - |';

describe('table metadata comments', () => {
  it('tells the two kinds apart', () => {
    expect(tableMetadataKind(WIDTHS)).toBe(TABLE_METADATA_KINDS.widths);
    expect(tableMetadataKind(STYLE)).toBe(TABLE_METADATA_KINDS.style);
    expect(tableMetadataKind('<!-- table-style: bold -->')).toBeNull();
    expect(tableMetadataKind('<!-- a comment -->')).toBeNull();
  });

  it.each([
    [`${WIDTHS}\n${STYLE}\n${TABLE}`, false],
    [`${STYLE}\n${WIDTHS}\n${TABLE}`, true]
  ])('splits both comments, in either order: %s', (source, isStyleFirst) => {
    const split = splitTableMetadata(source);
    expect(split.widthsComment).toBe(WIDTHS);
    expect(split.widths).toEqual([80, null]);
    expect(split.styleComment).toBe(STYLE);
    expect(split.style?.headerColumn).toBe(true);
    expect(split.isStyleFirst).toBe(isStyleFirst);
    expect(split.table).toBe(TABLE);
  });

  it('splits one comment of either kind', () => {
    expect(splitTableMetadata(`${STYLE}\n${TABLE}`)).toMatchObject({
      widthsComment: '',
      widths: null,
      styleComment: STYLE,
      isStyleFirst: false,
      table: TABLE
    });
    expect(splitTableMetadata(`${WIDTHS}\n${TABLE}`)).toMatchObject({
      widthsComment: WIDTHS,
      styleComment: '',
      style: null,
      table: TABLE
    });
  });

  it('keeps a second comment of the same kind, or anything else, in the table', () => {
    expect(splitTableMetadata(`${STYLE}\n${STYLE}\n${TABLE}`)).toMatchObject({
      styleComment: STYLE,
      table: `${STYLE}\n${TABLE}`
    });
    const invalid = `<!-- table-style: nope -->\n${TABLE}`;
    expect(splitTableMetadata(invalid)).toMatchObject({
      styleComment: '',
      table: invalid
    });
    expect(splitTableMetadata(TABLE).table).toBe(TABLE);
  });
});
