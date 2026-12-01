/**
 * Table view rules applied in the client: which columns show, and the row
 * order. All rows are loaded, so a view sort never needs the backend; without
 * one, rows keep the backend's creation order (oldest first).
 */
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto,
  DatabaseSortDto,
  DatabaseViewDto
} from '../api/database.contracts';
import { COLUMN_TYPES } from './column-value';

export const SORT_DIRECTIONS = {
  ascending: 'ascending',
  descending: 'descending'
} as const;

export type SortDirection =
  (typeof SORT_DIRECTIONS)[keyof typeof SORT_DIRECTIONS];

/** Sort keys that are not columns. */
export const SORT_KEYS = {
  title: 'title',
  createdAt: 'createdAt'
} as const;

export const EMPTY_VIEW: DatabaseViewDto = {
  hiddenColumnIds: [],
  sort: null,
  columnWidths: {}
};

/** Width key of the title column; property columns use their id. */
export const TITLE_COLUMN_WIDTH_KEY = 'title';

/** Column width bounds in CSS pixels (the backend enforces the same). */
export const MIN_COLUMN_WIDTH = 100;
export const MAX_COLUMN_WIDTH = 1200;
/** Widths of columns that were never resized. */
export const DEFAULT_TITLE_COLUMN_WIDTH = 280;
export const DEFAULT_PROPERTY_COLUMN_WIDTH = 200;

/** A whole number of pixels within the column width bounds. */
export function clampColumnWidth(width: number): number {
  return Math.min(
    MAX_COLUMN_WIDTH,
    Math.max(MIN_COLUMN_WIDTH, Math.round(width))
  );
}

export function defaultColumnWidth(key: string): number {
  return key === TITLE_COLUMN_WIDTH_KEY
    ? DEFAULT_TITLE_COLUMN_WIDTH
    : DEFAULT_PROPERTY_COLUMN_WIDTH;
}

/** The width a column shows: its stored width, or the default. */
export function columnWidthOf(view: DatabaseViewDto, key: string): number {
  const stored = view.columnWidths[key];
  return typeof stored === 'number' ? stored : defaultColumnWidth(key);
}

/**
 * The view with the column `key` resized to `width` (clamped), or back to
 * its default width when `width` is `null`.
 */
export function withColumnWidth(
  view: DatabaseViewDto,
  key: string,
  width: number | null
): DatabaseViewDto {
  const columnWidths = { ...view.columnWidths };
  if (width === null) {
    delete columnWidths[key];
  } else {
    columnWidths[key] = clampColumnWidth(width);
  }
  return { ...view, columnWidths };
}

/** Width keys of columns that no longer exist are left out. */
export function prunedColumnWidths(
  view: DatabaseViewDto,
  columns: ReadonlyArray<ColumnDto>
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(view.columnWidths).filter(
      ([key]) =>
        key === TITLE_COLUMN_WIDTH_KEY ||
        columns.some(column => column.id === key)
    )
  );
}

/**
 * The newer of two copies of one database: the schema (name, columns) of the
 * copy with the higher `schemaVersion`, the view of the one with the higher
 * `viewVersion`. A mutation result can arrive before the refetched snapshot.
 */
export function newestDatabase(
  snapshot: DatabaseDto,
  known: DatabaseDto | undefined
): DatabaseDto {
  if (!known || known.id !== snapshot.id) {
    return snapshot;
  }
  const schema =
    known.schemaVersion > snapshot.schemaVersion ? known : snapshot;
  const view = known.viewVersion > snapshot.viewVersion ? known : snapshot;
  if (schema === snapshot && view === snapshot) {
    return snapshot;
  }
  return { ...schema, view: view.view, viewVersion: view.viewVersion };
}

export function isSortDirection(value: string): value is SortDirection {
  return (
    value === SORT_DIRECTIONS.ascending || value === SORT_DIRECTIONS.descending
  );
}

export function visibleColumns(
  columns: ReadonlyArray<ColumnDto>,
  view: DatabaseViewDto
): ColumnDto[] {
  return columns.filter(column => !view.hiddenColumnIds.includes(column.id));
}

/** The view with `columnId` hidden or shown; column order follows `columns`. */
export function withColumnHidden(
  view: DatabaseViewDto,
  columns: ReadonlyArray<ColumnDto>,
  columnId: string,
  isHidden: boolean
): DatabaseViewDto {
  const hidden = new Set(view.hiddenColumnIds);
  if (isHidden) {
    hidden.add(columnId);
  } else {
    hidden.delete(columnId);
  }
  return {
    ...view,
    hiddenColumnIds: columns
      .map(column => column.id)
      .filter(id => hidden.has(id))
  };
}

export function withEveryColumnHidden(
  view: DatabaseViewDto,
  columns: ReadonlyArray<ColumnDto>,
  isHidden: boolean
): DatabaseViewDto {
  return {
    ...view,
    hiddenColumnIds: isHidden ? columns.map(column => column.id) : []
  };
}

export function withSort(
  view: DatabaseViewDto,
  sort: DatabaseSortDto | null
): DatabaseViewDto {
  return { ...view, sort };
}

/** Direction the table is sorted by `key`, or `null` when it is not. */
export function sortDirectionOf(
  view: DatabaseViewDto,
  key: string
): SortDirection | null {
  const sort = view.sort;
  if (!sort || sort.key !== key || !isSortDirection(sort.direction)) {
    return null;
  }
  return sort.direction;
}

type SortValue =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'empty' };

const EMPTY: SortValue = { kind: 'empty' };

const collator = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true
});

function columnSortValue(row: DatabaseRowDto, column: ColumnDto): SortValue {
  switch (column.type) {
    case COLUMN_TYPES.createdTime:
      return { kind: 'number', value: row.createdAt };
    case COLUMN_TYPES.lastEditedTime:
      return { kind: 'number', value: row.updatedAt };
    default:
      break;
  }
  if (row.invalidColumnIds.includes(column.id)) {
    return EMPTY;
  }
  const raw = row.properties[column.id];
  switch (column.type) {
    case COLUMN_TYPES.number:
      return typeof raw === 'number' ? { kind: 'number', value: raw } : EMPTY;
    case COLUMN_TYPES.checkbox:
      // Unchecked sorts before checked; there is no "empty" checkbox.
      return { kind: 'number', value: raw === true ? 1 : 0 };
    case COLUMN_TYPES.select: {
      // Options sort in their defined order, like Notion.
      const index =
        typeof raw === 'string' ? (column.options ?? []).indexOf(raw) : -1;
      return index === -1 ? EMPTY : { kind: 'number', value: index };
    }
    case COLUMN_TYPES.text:
    case COLUMN_TYPES.url:
    case COLUMN_TYPES.email:
    case COLUMN_TYPES.phone:
    case COLUMN_TYPES.date:
      return typeof raw === 'string' && raw !== ''
        ? { kind: 'text', value: raw }
        : EMPTY;
    default:
      return EMPTY;
  }
}

function sortValue(
  row: DatabaseRowDto,
  key: string,
  columns: ReadonlyArray<ColumnDto>
): SortValue {
  if (key === SORT_KEYS.title) {
    return row.title === '' ? EMPTY : { kind: 'text', value: row.title };
  }
  if (key === SORT_KEYS.createdAt) {
    return { kind: 'number', value: row.createdAt };
  }
  const column = columns.find(candidate => candidate.id === key);
  return column ? columnSortValue(row, column) : EMPTY;
}

function compareValues(left: SortValue, right: SortValue): number {
  if (left.kind === 'number' && right.kind === 'number') {
    return left.value - right.value;
  }
  if (left.kind === 'text' && right.kind === 'text') {
    return collator.compare(left.value, right.value);
  }
  return 0;
}

/**
 * Rows in view order. Without a sort (or with one on a column that no longer
 * exists) the given order is kept. Empty values always go last, and ties keep
 * the given (creation) order.
 */
export function sortRows(
  rows: ReadonlyArray<DatabaseRowDto>,
  columns: ReadonlyArray<ColumnDto>,
  sort: DatabaseSortDto | null
): DatabaseRowDto[] {
  if (!sort) {
    return [...rows];
  }
  const sign = sort.direction === SORT_DIRECTIONS.descending ? -1 : 1;
  const keyed = rows.map((row, index) => ({
    row,
    index,
    value: sortValue(row, sort.key, columns)
  }));
  keyed.sort((left, right) => {
    const isLeftEmpty = left.value.kind === 'empty';
    const isRightEmpty = right.value.kind === 'empty';
    if (isLeftEmpty !== isRightEmpty) {
      return isLeftEmpty ? 1 : -1;
    }
    const order = compareValues(left.value, right.value) * sign;
    return order !== 0 ? order : left.index - right.index;
  });
  return keyed.map(entry => entry.row);
}
