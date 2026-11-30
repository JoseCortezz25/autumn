import { describe, expect, it } from 'vitest';
import { columnTypeLabel } from '../messages';
import { filterColumnTypes } from './column-type-search';
import { COLUMN_TYPE_ORDER } from './column-value';

describe('filterColumnTypes', () => {
  it('keeps every type for an empty query', () => {
    expect(filterColumnTypes(COLUMN_TYPE_ORDER, columnTypeLabel, ' ')).toEqual([
      ...COLUMN_TYPE_ORDER
    ]);
  });

  it('matches labels case-insensitively, in display order', () => {
    expect(
      filterColumnTypes(COLUMN_TYPE_ORDER, columnTypeLabel, 'TIME')
    ).toEqual(['created_time', 'last_edited_time']);
    expect(
      filterColumnTypes(COLUMN_TYPE_ORDER, columnTypeLabel, 'zzz')
    ).toEqual([]);
  });
});

describe('columnTypeLabel', () => {
  it('labels every type and marks unknown ones as unsupported', () => {
    expect(columnTypeLabel('url')).toBe('URL');
    expect(columnTypeLabel('last_edited_time')).toBe('Last edited time');
    expect(columnTypeLabel('relation')).toBe('Unsupported type (relation)');
  });
});
