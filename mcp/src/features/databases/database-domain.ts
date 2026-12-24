import { AppError } from '../../shared/app-error';
import {
  MAX_COLUMN_NAME_CHARS,
  MAX_COLUMNS,
  MAX_DATABASE_NAME_CHARS,
  MAX_SELECT_OPTION_CHARS,
  MAX_SELECT_OPTIONS,
  MAX_TEXT_PROPERTY_CHARS
} from '../../shared/contract';
import {
  countCharacters,
  hasControlCharacters,
  parseUuid,
  trimWhiteSpace
} from '../../shared/text-rules';

/** Canonical lowercase hyphenated UUID of a database. */
export type DatabaseId = string & { readonly brand: 'DatabaseId' };
/** Canonical lowercase hyphenated UUID of a column (key in `properties`). */
export type ColumnId = string & { readonly brand: 'ColumnId' };

/** Closed set of column types a caller may create (contract §10.2). */
export const COLUMN_TYPES = [
  'text',
  'number',
  'select',
  'checkbox',
  'date',
  'url',
  'email',
  'phone',
  'created_time',
  'last_edited_time'
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

/** Types computed from the row note (`createdAt`, `updatedAt`); never stored. */
export const COMPUTED_COLUMN_TYPES = [
  'created_time',
  'last_edited_time'
] as const satisfies ReadonlyArray<ColumnType>;

/**
 * A stored type this build does not know (written by a newer build). It is
 * read-only here and written back unchanged, so reading never fails on it.
 */
export type UnsupportedColumnType = string & {
  readonly brand: 'UnsupportedColumnType';
};
export type StoredColumnType = ColumnType | UnsupportedColumnType;

export interface Column {
  id: ColumnId;
  name: string;
  type: StoredColumnType;
  /** Only `select` columns carry options; empty for every other type. */
  options: string[];
  /** Color of every option, by name (contract §10.2); empty without options. */
  optionColors: Record<string, OptionColor>;
}

/** Closed set of select option colors, in display order (contract §10.2). */
export const SELECT_OPTION_COLORS = [
  'default',
  'gray',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'red'
] as const;
export type OptionColor = (typeof SELECT_OPTION_COLORS)[number];
export const DEFAULT_OPTION_COLOR: OptionColor = 'default';

function isOptionColor(raw: string): raw is OptionColor {
  return (SELECT_OPTION_COLORS as ReadonlyArray<string>).includes(raw);
}

/** Reads a stored color; a name this build does not know reads as `default`. */
export function optionColorFromStored(raw: unknown): OptionColor {
  return typeof raw === 'string' && isOptionColor(raw)
    ? raw
    : DEFAULT_OPTION_COLOR;
}

/**
 * Parses caller colors (option name -> color): every key must name one of
 * `options` and every color must be in the closed set.
 */
export function parseOptionColors(
  options: readonly string[],
  raw: Readonly<Record<string, string>> | null | undefined
): Record<string, OptionColor> {
  const entries = Object.entries(raw ?? {}).map(
    ([rawName, rawColor]): [string, OptionColor] => {
      if (!isOptionColor(rawColor)) {
        throw AppError.validation(
          `The option color is not supported. Use one of: ${SELECT_OPTION_COLORS.join(', ')}.`
        );
      }
      const name = trimWhiteSpace(rawName);
      if (!options.includes(name)) {
        throw AppError.validation(
          'An option color names an option that is not in the list.'
        );
      }
      return [name, rawColor];
    }
  );
  // `fromEntries` defines own properties, so an option named `__proto__` is safe.
  return Object.fromEntries(entries);
}

/** The color stored for `option` (own properties only), if any. */
export function optionColorOf(
  colors: Readonly<Record<string, OptionColor>>,
  option: string
): OptionColor | undefined {
  return Object.hasOwn(colors, option) ? colors[option] : undefined;
}

/**
 * The color of every option: the one sent, else the current color of the
 * option with the same name, else `default`.
 */
export function resolveOptionColors(
  options: readonly string[],
  sent: Readonly<Record<string, OptionColor>>,
  previous: Readonly<Record<string, OptionColor>>
): Record<string, OptionColor> {
  return Object.fromEntries(
    options.map(option => [
      option,
      optionColorOf(sent, option) ??
        optionColorOf(previous, option) ??
        DEFAULT_OPTION_COLOR
    ])
  );
}

export const SORT_KEY_TITLE = 'title';
export const SORT_KEY_CREATED_AT = 'createdAt';
export const SORT_DIRECTIONS = ['ascending', 'descending'] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

/** `key` is a column id, `title` or `createdAt`. */
export interface ViewSort {
  key: string;
  direction: SortDirection;
}

/**
 * Table view (contract §10.5), stored in `databases.view` apart from the
 * schema. This server reads it and never writes it; schema changes keep it.
 */
export const ROW_FILTER_OPERATORS = [
  'eq',
  'neq',
  'contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty'
] as const;
export type RowFilterOperator = (typeof ROW_FILTER_OPERATORS)[number];

export interface RowFilter {
  /** Column id (UUID), column name (case-insensitive), or `title`. */
  column: string;
  operator?: RowFilterOperator;
  value?: unknown;
}

export interface DatabaseView {
  hiddenColumnIds: ColumnId[];
  sort: ViewSort | null;
}

export interface Database {
  id: DatabaseId;
  hostNoteId: string;
  name: string;
  columns: Column[];
  /** Bumped by every schema change; passed back as the optimistic guard. */
  schemaVersion: number;
  /** Already pruned of columns that no longer exist. */
  view: DatabaseView;
  /** Bumped by every view change (the app's); independent of `schemaVersion`. */
  viewVersion: number;
  createdAt: number;
  updatedAt: number;
}

/** A schema mutation; column identity is the stable id (contract §10.2). */
export type SchemaChange =
  | { kind: 'rename_database'; name: string }
  | {
      kind: 'add_column';
      id: ColumnId;
      name: string;
      type: ColumnType;
      options: string[];
      optionColors?: Record<string, OptionColor>;
      /** Index of the new column (0 = first); `null` appends it. */
      position: number | null;
    }
  | { kind: 'rename_column'; columnId: ColumnId; name: string }
  | {
      kind: 'change_column_type';
      columnId: ColumnId;
      type: ColumnType;
      options: string[];
      optionColors?: Record<string, OptionColor>;
    }
  | {
      kind: 'replace_select_options';
      columnId: ColumnId;
      options: string[];
      /** Colors sent by the caller; other options keep their current color. */
      optionColors: Record<string, OptionColor>;
    }
  | {
      kind: 'rename_select_option';
      columnId: ColumnId;
      from: string;
      to: string;
    }
  | { kind: 'delete_column'; columnId: ColumnId }
  | { kind: 'reorder_columns'; columnIds: ColumnId[] };

function parseIdentifier(raw: string, message: string): string {
  const id = parseUuid(raw);
  if (id === null) {
    throw AppError.validation(message);
  }
  return id;
}

export function parseDatabaseId(raw: string): DatabaseId {
  return parseIdentifier(raw, 'The database id is not valid.') as DatabaseId;
}

export function parseColumnId(raw: string): ColumnId {
  return parseIdentifier(raw, 'The column id is not valid.') as ColumnId;
}

/** Trimmed, bounded, control-free display name (database or column). */
function parseBoundedName(
  raw: string,
  maxChars: number,
  label: string
): string {
  const trimmed = trimWhiteSpace(raw);
  const length = countCharacters(trimmed);
  if (length === 0) {
    throw AppError.validation(`The ${label} cannot be empty.`);
  }
  if (length > maxChars) {
    throw AppError.validation(
      `The ${label} cannot exceed ${maxChars} characters.`
    );
  }
  if (hasControlCharacters(trimmed)) {
    throw AppError.validation(
      `The ${label} cannot contain control characters.`
    );
  }
  return trimmed;
}

export function parseDatabaseName(raw: string): string {
  return parseBoundedName(raw, MAX_DATABASE_NAME_CHARS, 'database name');
}

export function parseColumnName(raw: string): string {
  return parseBoundedName(raw, MAX_COLUMN_NAME_CHARS, 'column name');
}

export function isColumnType(raw: string): raw is ColumnType {
  return (COLUMN_TYPES as readonly string[]).includes(raw);
}

/** Parses a caller-provided type: only the closed set is accepted. */
export function parseColumnType(raw: string): ColumnType {
  if (isColumnType(raw)) {
    return raw;
  }
  throw AppError.validation(
    `The column type is not supported. Use one of: ${COLUMN_TYPES.join(', ')}.`
  );
}

/** Reads a stored type; an unknown name is kept as an unsupported type. */
export function columnTypeFromStored(raw: string): StoredColumnType {
  return isColumnType(raw) ? raw : (raw as UnsupportedColumnType);
}

export function isComputedColumnType(type: StoredColumnType): boolean {
  return (COMPUTED_COLUMN_TYPES as readonly string[]).includes(type);
}

/** True when row values of this type can be written and validated. */
export function isWritableColumnType(type: StoredColumnType): boolean {
  return isColumnType(type) && !isComputedColumnType(type);
}

/** White space (Unicode `White_Space`) or control characters, like the Rust core. */
const SPACE_OR_CONTROL = /[\p{White_Space}\p{Cc}]/u;

/**
 * Lenient absolute URL: `http://` or `https://` (any case), a non-empty host
 * part, and no white space or control characters (contract §10.3).
 */
export function isUrlValue(raw: string): boolean {
  if (SPACE_OR_CONTROL.test(raw)) {
    return false;
  }
  const separator = raw.indexOf('://');
  if (separator === -1) {
    return false;
  }
  const scheme = raw.slice(0, separator).toLowerCase();
  const authority = raw.slice(separator + 3).split(/[/?#]/)[0] ?? '';
  return (scheme === 'http' || scheme === 'https') && authority !== '';
}

/**
 * Lenient `local@domain.tld`: one `@`, a non-empty local part, and a domain of
 * at least two non-empty dot-separated labels; no white space or control characters.
 */
export function isEmailValue(raw: string): boolean {
  if (SPACE_OR_CONTROL.test(raw)) {
    return false;
  }
  const at = raw.indexOf('@');
  if (at === -1) {
    return false;
  }
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  return (
    local !== '' &&
    !domain.includes('@') &&
    domain.includes('.') &&
    domain.split('.').every(label => label !== '')
  );
}

/** Digits plus `+ - ( ) .` and spaces, with at least one digit. */
export function isPhoneValue(raw: string): boolean {
  return /[0-9]/.test(raw) && /^[0-9+\-(). ]+$/.test(raw);
}

/** One option name: trimmed, non-empty, bounded, control-free. */
export function parseSelectOptionName(raw: string): string {
  const trimmed = trimWhiteSpace(raw);
  if (trimmed === '') {
    throw AppError.validation('A select option cannot be empty.');
  }
  if (countCharacters(trimmed) > MAX_SELECT_OPTION_CHARS) {
    throw AppError.validation(
      `A select option cannot exceed ${MAX_SELECT_OPTION_CHARS} characters.`
    );
  }
  if (hasControlCharacters(trimmed)) {
    throw AppError.validation(
      'A select option cannot contain control characters.'
    );
  }
  return trimmed;
}

/** Select options: unique, non-empty, bounded, trimmed. */
export function parseSelectOptions(raw: readonly string[]): string[] {
  if (raw.length > MAX_SELECT_OPTIONS) {
    throw AppError.validation(
      `A select column cannot have more than ${MAX_SELECT_OPTIONS} options.`
    );
  }
  const options: string[] = [];
  for (const option of raw) {
    const trimmed = parseSelectOptionName(option);
    if (options.includes(trimmed)) {
      throw AppError.validation('Select options must be unique.');
    }
    options.push(trimmed);
  }
  return options;
}

/**
 * Parses a column type and its options. Only `select` carries options; any
 * other type with a non-empty option list is rejected.
 */
export function parseTypeAndOptions(
  rawType: string,
  rawOptions: readonly string[] | null | undefined
): { type: ColumnType; options: string[] } {
  const type = parseColumnType(rawType);
  if (type === 'select') {
    return {
      type,
      options:
        rawOptions === null || rawOptions === undefined
          ? []
          : parseSelectOptions(rawOptions)
    };
  }
  if (
    rawOptions !== null &&
    rawOptions !== undefined &&
    rawOptions.length > 0
  ) {
    throw AppError.validation('Only select columns can have options.');
  }
  return { type, options: [] };
}

export function validateColumnCount(count: number): void {
  if (count > MAX_COLUMNS) {
    throw AppError.validation(
      `A database cannot have more than ${MAX_COLUMNS} columns.`
    );
  }
}

/** `YYYY-MM-DD` with a real calendar date (leap years included). */
export function isIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return false;
  }
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  if (month < 1 || month > 12 || day === 0) {
    return false;
  }
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  let daysInMonth = 31;
  if (month === 2) {
    daysInMonth = leap ? 29 : 28;
  } else if ([4, 6, 9, 11].includes(month)) {
    daysInMonth = 30;
  }
  return day <= daysInMonth;
}

/**
 * Validates one property value against its column (contract §10.3) and
 * returns the value to store. `null` (clear) is handled by the caller.
 */
export function validatePropertyValue(column: Column, value: unknown): unknown {
  const invalid = (): AppError =>
    AppError.validation(
      `The value does not match the column type ${column.type}.`
    );
  const boundedText = (): string => {
    if (typeof value !== 'string') {
      throw invalid();
    }
    if (countCharacters(value) > MAX_TEXT_PROPERTY_CHARS) {
      throw AppError.validation(
        `A ${column.type} value cannot exceed ${MAX_TEXT_PROPERTY_CHARS} characters.`
      );
    }
    return value;
  };
  if (!isColumnType(column.type)) {
    throw AppError.validation(
      'This column type is not supported by this version of autumn.'
    );
  }
  switch (column.type) {
    case 'text':
      return boundedText();
    case 'url':
      if (!isUrlValue(boundedText())) {
        throw AppError.validation(
          'A URL value must be an absolute http or https URL.'
        );
      }
      return value;
    case 'email':
      if (!isEmailValue(boundedText())) {
        throw AppError.validation(
          'An email value must look like name@example.com.'
        );
      }
      return value;
    case 'phone':
      if (!isPhoneValue(boundedText())) {
        throw AppError.validation(
          'A phone value can only hold digits, spaces and + - ( ) . characters.'
        );
      }
      return value;
    case 'created_time':
    case 'last_edited_time':
      throw AppError.validation(
        'This column is computed from the row and cannot be written.'
      );
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw invalid();
      }
      return value;
    case 'checkbox':
      if (typeof value !== 'boolean') {
        throw invalid();
      }
      return value;
    case 'select':
      if (typeof value !== 'string') {
        throw invalid();
      }
      if (!column.options.includes(value)) {
        throw AppError.validation(
          'The value is not one of the column options.'
        );
      }
      return value;
    case 'date':
      if (typeof value !== 'string') {
        throw invalid();
      }
      if (!isIsoDate(value)) {
        throw AppError.validation('A date value must be YYYY-MM-DD.');
      }
      return value;
  }
}

/** True when a stored value fits the column's current type and options. */
export function valueMatchesColumn(column: Column, value: unknown): boolean {
  try {
    validatePropertyValue(column, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Ids of the columns whose stored value does not fit the schema. The raw value
 * stays in `properties`; keys that are not columns are ignored, and so are
 * computed and unsupported columns (a leftover value is never shown).
 */
export function invalidColumnIds(
  database: Database,
  properties: Record<string, unknown>
): string[] {
  return database.columns
    .filter(
      column =>
        isWritableColumnType(column.type) &&
        Object.hasOwn(properties, column.id) &&
        !valueMatchesColumn(column, properties[column.id])
    )
    .map(column => column.id);
}

function parseSortDirection(raw: unknown): SortDirection | null {
  return typeof raw === 'string' &&
    (SORT_DIRECTIONS as readonly string[]).includes(raw)
    ? (raw as SortDirection)
    : null;
}

function parseSortKey(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  if (raw === SORT_KEY_TITLE || raw === SORT_KEY_CREATED_AT) {
    return raw;
  }
  return parseUuid(raw);
}

/**
 * Decodes `databases.view` like the Rust core: leniently (entries that do not
 * parse are dropped, never an error), then pruned of columns that no longer exist.
 */
export function decodeView(raw: string, columns: Column[]): DatabaseView {
  const empty: DatabaseView = { hiddenColumnIds: [], sort: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return empty;
  }
  const stored = parsed as { hiddenColumnIds?: unknown; sort?: unknown };
  const exists = (id: string): boolean =>
    columns.some(column => column.id === id);
  const hiddenColumnIds = Array.isArray(stored.hiddenColumnIds)
    ? stored.hiddenColumnIds
        .map(id => (typeof id === 'string' ? parseUuid(id) : null))
        .filter((id): id is string => id !== null && exists(id))
        .map(id => id as ColumnId)
    : [];
  let sort: ViewSort | null = null;
  if (typeof stored.sort === 'object' && stored.sort !== null) {
    const candidate = stored.sort as { key?: unknown; direction?: unknown };
    const key = parseSortKey(candidate.key);
    const direction = parseSortDirection(candidate.direction);
    const keyExists =
      key === SORT_KEY_TITLE ||
      key === SORT_KEY_CREATED_AT ||
      (key !== null && exists(key));
    if (key !== null && direction !== null && keyExists) {
      sort = { key, direction };
    }
  }
  return { hiddenColumnIds, sort };
}

export function resolveColumnByIdOrName(
  database: Database,
  rawKey: string
): Column {
  const uuid = parseUuid(rawKey);
  if (uuid !== null) {
    const byId = database.columns.find(column => column.id === uuid);
    if (byId !== undefined) {
      return byId;
    }
  }
  const normalized = trimWhiteSpace(rawKey).toLowerCase();
  if (normalized !== '') {
    const matches = database.columns.filter(
      column => column.name.toLowerCase() === normalized
    );
    if (matches.length === 1 && matches[0] !== undefined) {
      return matches[0];
    }
    if (matches.length > 1) {
      throw AppError.validation(
        `Multiple columns are named "${rawKey}". Pass the column id instead.`
      );
    }
  }
  throw AppError.validation('The property is not a column of this database.');
}

export function encodeView(view: DatabaseView): string {
  const payload: {
    hiddenColumnIds?: ColumnId[];
    sort?: ViewSort;
  } = {};
  if (view.hiddenColumnIds.length > 0) {
    payload.hiddenColumnIds = view.hiddenColumnIds;
  }
  if (view.sort !== null) {
    payload.sort = view.sort;
  }
  return JSON.stringify(payload);
}

export function validateViewUpdate(
  database: Database,
  hiddenColumnIds: readonly string[] | undefined,
  sort: { key: string; direction: string } | null | undefined
): DatabaseView {
  const columnExists = (id: string): boolean =>
    database.columns.some(column => column.id === id);

  let nextHidden = database.view.hiddenColumnIds;
  if (hiddenColumnIds !== undefined) {
    const seen = new Set<string>();
    const parsed: ColumnId[] = [];
    for (const rawId of hiddenColumnIds) {
      const id = parseColumnId(rawId);
      if (!columnExists(id)) {
        throw AppError.notFound('A hidden column does not exist in this database.');
      }
      if (!seen.has(id)) {
        seen.add(id);
        parsed.push(id);
      }
    }
    nextHidden = parsed;
  }

  let nextSort = database.view.sort;
  if (sort === null) {
    nextSort = null;
  } else if (sort !== undefined) {
    const direction = parseSortDirection(sort.direction);
    if (direction === null) {
      throw AppError.validation(
        `The sort direction must be one of: ${SORT_DIRECTIONS.join(', ')}.`
      );
    }
    let key: string;
    if (sort.key === SORT_KEY_TITLE || sort.key === SORT_KEY_CREATED_AT) {
      key = sort.key;
    } else {
      key = resolveColumnByIdOrName(database, sort.key).id;
    }
    nextSort = { key, direction };
  }

  return { hiddenColumnIds: nextHidden, sort: nextSort };
}

function columnValueForRow(
  column: Column,
  row: { createdAt: number; updatedAt: number; properties: Record<string, unknown> }
): unknown {
  if (column.type === 'created_time') {
    return row.createdAt;
  }
  if (column.type === 'last_edited_time') {
    return row.updatedAt;
  }
  return Object.hasOwn(row.properties, column.id)
    ? row.properties[column.id]
    : undefined;
}

function isEmptyCell(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b);
  }
  return String(a).localeCompare(String(b), undefined, {
    sensitivity: 'base',
    numeric: true
  });
}

export function rowMatchesFilter(
  database: Database,
  row: {
    title: string;
    createdAt: number;
    updatedAt: number;
    properties: Record<string, unknown>;
  },
  filter: RowFilter
): boolean {
  const operator: RowFilterOperator = filter.operator ?? 'eq';
  const rawColumn = trimWhiteSpace(filter.column);
  let cellValue: unknown;
  if (rawColumn.toLowerCase() === 'title') {
    cellValue = row.title;
  } else {
    const column = resolveColumnByIdOrName(database, rawColumn);
    cellValue = columnValueForRow(column, row);
  }
  switch (operator) {
    case 'is_empty':
      return isEmptyCell(cellValue);
    case 'is_not_empty':
      return !isEmptyCell(cellValue);
    case 'eq':
      if (isEmptyCell(cellValue)) {
        return filter.value === null || filter.value === undefined || filter.value === '';
      }
      if (typeof cellValue === 'string' && typeof filter.value === 'string') {
        return cellValue.toLowerCase() === filter.value.toLowerCase();
      }
      return cellValue === filter.value;
    case 'neq':
      if (isEmptyCell(cellValue)) {
        return filter.value !== null && filter.value !== undefined && filter.value !== '';
      }
      if (typeof cellValue === 'string' && typeof filter.value === 'string') {
        return cellValue.toLowerCase() !== filter.value.toLowerCase();
      }
      return cellValue !== filter.value;
    case 'contains':
      if (isEmptyCell(cellValue) || filter.value === undefined || filter.value === null) {
        return false;
      }
      return String(cellValue)
        .toLowerCase()
        .includes(String(filter.value).toLowerCase());
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (isEmptyCell(cellValue) || filter.value === undefined || filter.value === null) {
        return false;
      }
      const cmp = compareValues(cellValue, filter.value);
      if (operator === 'gt') {
        return cmp > 0;
      }
      if (operator === 'gte') {
        return cmp >= 0;
      }
      if (operator === 'lt') {
        return cmp < 0;
      }
      return cmp <= 0;
    }
  }
}

export function sortRowsByView<
  TRow extends {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    properties: Record<string, unknown>;
  }
>(database: Database, rows: readonly TRow[]): TRow[] {
  const sort = database.view.sort;
  if (sort === null) {
    return [...rows];
  }
  const direction = sort.direction === 'ascending' ? 1 : -1;
  const column =
    sort.key === SORT_KEY_TITLE || sort.key === SORT_KEY_CREATED_AT
      ? null
      : (database.columns.find(candidate => candidate.id === sort.key) ?? null);
  if (
    sort.key !== SORT_KEY_TITLE &&
    sort.key !== SORT_KEY_CREATED_AT &&
    column === null
  ) {
    return [...rows];
  }
  const valueOf = (row: TRow): unknown => {
    if (sort.key === SORT_KEY_TITLE) {
      return row.title;
    }
    if (sort.key === SORT_KEY_CREATED_AT) {
      return row.createdAt;
    }
    return column !== null ? columnValueForRow(column, row) : undefined;
  };
  return [...rows].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    const emptyA = isEmptyCell(va);
    const emptyB = isEmptyCell(vb);
    if (emptyA && emptyB) {
      return a.id.localeCompare(b.id);
    }
    if (emptyA) {
      return 1;
    }
    if (emptyB) {
      return -1;
    }
    const cmp = compareValues(va, vb);
    if (cmp !== 0) {
      return cmp * direction;
    }
    return a.id.localeCompare(b.id);
  });
}

function columnIndex(database: Database, columnId: ColumnId): number {
  const index = database.columns.findIndex(column => column.id === columnId);
  if (index === -1) {
    throw AppError.notFound('The column does not exist.');
  }
  return index;
}

function columnById(database: Database, columnId: ColumnId): Column {
  const column = database.columns.find(candidate => candidate.id === columnId);
  if (column === undefined) {
    throw AppError.notFound('The column does not exist.');
  }
  return column;
}

function reorderColumns(columns: Column[], columnIds: ColumnId[]): Column[] {
  const notAPermutation = (): AppError =>
    AppError.validation(
      'The column order must list every column exactly once.'
    );
  if (columnIds.length !== columns.length) {
    throw notAPermutation();
  }
  const seen = new Set<string>();
  return columnIds.map(id => {
    if (seen.has(id)) {
      throw notAPermutation();
    }
    seen.add(id);
    const column = columns.find(candidate => candidate.id === id);
    if (column === undefined) {
      throw notAPermutation();
    }
    return column;
  });
}

function selectColumnById(database: Database, id: ColumnId): Column {
  const column = columnById(database, id);
  if (column.type !== 'select') {
    throw AppError.validation('Only select columns can have options.');
  }
  return column;
}

/**
 * Applies `change` and bumps `schemaVersion` by one. Never refused because of
 * existing row values; row values are never touched here (the repository
 * renames the values of a renamed option in the same transaction).
 */
export function applySchemaChange(
  database: Database,
  change: SchemaChange
): Database {
  const next: Database = {
    ...database,
    columns: database.columns.map(column => ({
      ...column,
      options: [...column.options],
      optionColors: { ...column.optionColors }
    }))
  };
  switch (change.kind) {
    case 'rename_database':
      next.name = change.name;
      break;
    case 'add_column': {
      validateColumnCount(next.columns.length + 1);
      const index = change.position ?? next.columns.length;
      if (index > next.columns.length) {
        throw AppError.validation('The column position is out of range.');
      }
      next.columns.splice(index, 0, {
        id: change.id,
        name: change.name,
        type: change.type,
        options: change.options,
        optionColors: resolveOptionColors(
          change.options,
          change.optionColors ?? {},
          {}
        )
      });
      break;
    }
    case 'rename_column':
      columnById(next, change.columnId).name = change.name;
      break;
    case 'change_column_type': {
      const column = columnById(next, change.columnId);
      column.type = change.type;
      column.optionColors = resolveOptionColors(
        change.options,
        change.optionColors ?? {},
        column.optionColors
      );
      column.options = change.options;
      break;
    }
    case 'replace_select_options': {
      const column = selectColumnById(next, change.columnId);
      column.optionColors = resolveOptionColors(
        change.options,
        change.optionColors,
        column.optionColors
      );
      column.options = change.options;
      break;
    }
    case 'rename_select_option': {
      const column = selectColumnById(next, change.columnId);
      const index = column.options.indexOf(change.from);
      if (index < 0) {
        throw AppError.notFound('The select option does not exist.');
      }
      if (change.from !== change.to && column.options.includes(change.to)) {
        throw AppError.validation('Select options must be unique.');
      }
      const color =
        optionColorOf(column.optionColors, change.from) ?? DEFAULT_OPTION_COLOR;
      column.options[index] = change.to;
      column.optionColors = resolveOptionColors(
        column.options,
        Object.fromEntries([[change.to, color]]),
        column.optionColors
      );
      break;
    }
    case 'delete_column':
      next.columns.splice(columnIndex(next, change.columnId), 1);
      break;
    case 'reorder_columns':
      next.columns = reorderColumns(next.columns, change.columnIds);
      break;
  }
  next.schemaVersion += 1;
  return next;
}
