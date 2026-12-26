import { describe, expect, it } from 'vitest';
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto
} from '../api/database.contracts';
import {
  DEFAULT_PROPERTY_COLUMN_WIDTH,
  DEFAULT_TITLE_COLUMN_WIDTH,
  EMPTY_VIEW,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  TITLE_COLUMN_WIDTH_KEY,
  clampColumnWidth,
  columnWidthOf,
  newestDatabase,
  prunedColumnWidths,
  sortDirectionOf,
  sortRows,
  visibleColumns,
  withColumnHidden,
  withColumnWidth,
  withEveryColumnHidden,
  withSort
} from './database-view';

const COLUMNS: ColumnDto[] = [
  {
    id: 'status',
    name: 'Status',
    type: 'select',
    options: ['Todo', 'Doing', 'Done']
  },
  { id: 'estimate', name: 'Estimate', type: 'number' },
  { id: 'done', name: 'Done', type: 'checkbox' },
  { id: 'notes', name: 'Notes', type: 'text' },
  { id: 'edited', name: 'Edited', type: 'last_edited_time' }
];

function row(
  id: string,
  properties: Record<string, unknown>,
  options: Partial<DatabaseRowDto> = {}
): DatabaseRowDto {
  return {
    id,
    title: id,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    parentId: 'host',
    databaseId: 'db',
    properties,
    invalidColumnIds: [],
    content: '',
    pinnedAt: null,
    icon: null,
    iconColor: null,
    ...options
  };
}

const ROWS: DatabaseRowDto[] = [
  row(
    'a',
    { status: 'Done', estimate: 3, notes: 'banana' },
    { createdAt: 1, updatedAt: 30 }
  ),
  row(
    'b',
    { status: 'Todo', estimate: 10, done: true },
    { createdAt: 2, updatedAt: 10 }
  ),
  row(
    'c',
    { estimate: 'oops', notes: 'Apple' },
    { createdAt: 3, updatedAt: 20, invalidColumnIds: ['estimate'] }
  ),
  row(
    'd',
    { status: 'Doing', notes: 'cherry' },
    { createdAt: 4, updatedAt: 40 }
  )
];

const ids = (rows: ReadonlyArray<DatabaseRowDto>) => rows.map(item => item.id);

describe('sortRows', () => {
  it('keeps the creation order without a sort', () => {
    expect(ids(sortRows(ROWS, COLUMNS, null))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sorts numbers both ways and always puts empty or invalid values last', () => {
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'estimate', direction: 'ascending' }))
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'estimate', direction: 'descending' }))
    ).toEqual(['b', 'a', 'c', 'd']);
  });

  it('sorts text case-insensitively and select values by option order', () => {
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'notes', direction: 'ascending' }))
    ).toEqual(['c', 'a', 'd', 'b']);
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'status', direction: 'ascending' }))
    ).toEqual(['b', 'd', 'a', 'c']);
  });

  it('sorts checkboxes unchecked first and computed times by the row timestamps', () => {
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'done', direction: 'descending' }))
    ).toEqual(['b', 'a', 'c', 'd']);
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'edited', direction: 'ascending' }))
    ).toEqual(['b', 'c', 'a', 'd']);
  });

  it('sorts by title and by creation time', () => {
    const titled = [
      row('x', {}, { title: 'beta', createdAt: 2 }),
      row('y', {}, { title: 'Alpha', createdAt: 1 })
    ];
    expect(
      ids(sortRows(titled, COLUMNS, { key: 'title', direction: 'ascending' }))
    ).toEqual(['y', 'x']);
    expect(
      ids(
        sortRows(titled, COLUMNS, { key: 'createdAt', direction: 'descending' })
      )
    ).toEqual(['x', 'y']);
  });

  it('keeps the order when the sort column no longer exists', () => {
    expect(
      ids(sortRows(ROWS, COLUMNS, { key: 'gone', direction: 'descending' }))
    ).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('view helpers', () => {
  it('hides and shows columns in column order without touching the sort', () => {
    const sorted = withSort(EMPTY_VIEW, {
      key: 'title',
      direction: 'ascending'
    });
    const hidden = withColumnHidden(
      withColumnHidden(sorted, COLUMNS, 'notes', true),
      COLUMNS,
      'status',
      true
    );
    expect(hidden.hiddenColumnIds).toEqual(['status', 'notes']);
    expect(hidden.sort).toEqual(sorted.sort);
    expect(visibleColumns(COLUMNS, hidden).map(column => column.id)).toEqual([
      'estimate',
      'done',
      'edited'
    ]);
    expect(
      withColumnHidden(hidden, COLUMNS, 'status', false).hiddenColumnIds
    ).toEqual(['notes']);
    expect(
      withEveryColumnHidden(hidden, COLUMNS, true).hiddenColumnIds
    ).toHaveLength(5);
    expect(
      withEveryColumnHidden(hidden, COLUMNS, false).hiddenColumnIds
    ).toEqual([]);
  });

  it('reports the sort direction of a key', () => {
    const view = withSort(EMPTY_VIEW, {
      key: 'status',
      direction: 'descending'
    });
    expect(sortDirectionOf(view, 'status')).toBe('descending');
    expect(sortDirectionOf(view, 'notes')).toBeNull();
    expect(sortDirectionOf(EMPTY_VIEW, 'status')).toBeNull();
  });
});

describe('newestDatabase', () => {
  const base: DatabaseDto = {
    id: 'db',
    hostNoteId: 'host',
    name: 'Tasks',
    columns: COLUMNS,
    schemaVersion: 2,
    view: EMPTY_VIEW,
    viewVersion: 1,
    createdAt: 0,
    updatedAt: 0
  };

  it('takes the schema and the view from whichever copy is newer', () => {
    const renamed = { ...base, name: 'Work', schemaVersion: 3 };
    const hidden = {
      ...base,
      view: { hiddenColumnIds: ['notes'], sort: null, columnWidths: {} },
      viewVersion: 2
    };
    expect(newestDatabase(base, undefined)).toBe(base);
    expect(newestDatabase(base, renamed).name).toBe('Work');
    const merged = newestDatabase(renamed, hidden);
    expect(merged.name).toBe('Work');
    expect(merged.view.hiddenColumnIds).toEqual(['notes']);
    expect(merged.viewVersion).toBe(2);
    expect(newestDatabase(renamed, base)).toBe(renamed);
  });
});

describe('column widths', () => {
  it('falls back to the default widths', () => {
    expect(columnWidthOf(EMPTY_VIEW, TITLE_COLUMN_WIDTH_KEY)).toBe(
      DEFAULT_TITLE_COLUMN_WIDTH
    );
    expect(columnWidthOf(EMPTY_VIEW, 'status')).toBe(
      DEFAULT_PROPERTY_COLUMN_WIDTH
    );
    expect(
      columnWidthOf({ ...EMPTY_VIEW, columnWidths: { status: 150 } }, 'status')
    ).toBe(150);
  });

  it('sets clamped whole widths and removes them on reset', () => {
    const wide = withColumnWidth(EMPTY_VIEW, 'status', 5000);
    expect(wide.columnWidths).toEqual({ status: MAX_COLUMN_WIDTH });
    const narrow = withColumnWidth(wide, 'title', 12.4);
    expect(narrow.columnWidths).toEqual({
      status: MAX_COLUMN_WIDTH,
      title: MIN_COLUMN_WIDTH
    });
    expect(withColumnWidth(narrow, 'status', 180.6).columnWidths.status).toBe(
      181
    );
    expect(withColumnWidth(narrow, 'status', null).columnWidths).toEqual({
      title: MIN_COLUMN_WIDTH
    });
    expect(EMPTY_VIEW.columnWidths).toEqual({});
    expect(clampColumnWidth(150)).toBe(150);
  });

  it('drops widths of columns that no longer exist', () => {
    const view = {
      ...EMPTY_VIEW,
      columnWidths: { title: 300, status: 150, gone: 400 }
    };
    expect(prunedColumnWidths(view, COLUMNS)).toEqual({
      title: 300,
      status: 150
    });
  });
});
