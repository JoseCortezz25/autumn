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

/** Closed set of column types (contract §10.2). */
export const COLUMN_TYPES = [
  'text',
  'number',
  'select',
  'checkbox',
  'date'
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export interface Column {
  id: ColumnId;
  name: string;
  type: ColumnType;
  /** Only `select` columns carry options; empty for every other type. */
  options: string[];
}

export interface Database {
  id: DatabaseId;
  hostNoteId: string;
  name: string;
  columns: Column[];
  /** Bumped by every schema change; passed back as the optimistic guard. */
  schemaVersion: number;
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
    }
  | { kind: 'rename_column'; columnId: ColumnId; name: string }
  | {
      kind: 'change_column_type';
      columnId: ColumnId;
      type: ColumnType;
      options: string[];
    }
  | { kind: 'replace_select_options'; columnId: ColumnId; options: string[] }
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

export function parseColumnType(raw: string): ColumnType {
  if ((COLUMN_TYPES as readonly string[]).includes(raw)) {
    return raw as ColumnType;
  }
  throw AppError.validation('The column type is not supported.');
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
    const trimmed = trimWhiteSpace(option);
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
  switch (column.type) {
    case 'text': {
      if (typeof value !== 'string') {
        throw invalid();
      }
      if (countCharacters(value) > MAX_TEXT_PROPERTY_CHARS) {
        throw AppError.validation(
          `A text value cannot exceed ${MAX_TEXT_PROPERTY_CHARS} characters.`
        );
      }
      return value;
    }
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
 * stays in `properties`; keys that are not columns are ignored.
 */
export function invalidColumnIds(
  database: Database,
  properties: Record<string, unknown>
): string[] {
  return database.columns
    .filter(
      column =>
        Object.hasOwn(properties, column.id) &&
        !valueMatchesColumn(column, properties[column.id])
    )
    .map(column => column.id);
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

/**
 * Applies `change` and bumps `schemaVersion` by one. Never refused because of
 * existing row values; row values are never touched here.
 */
export function applySchemaChange(
  database: Database,
  change: SchemaChange
): Database {
  const next: Database = {
    ...database,
    columns: database.columns.map(column => ({
      ...column,
      options: [...column.options]
    }))
  };
  switch (change.kind) {
    case 'rename_database':
      next.name = change.name;
      break;
    case 'add_column':
      validateColumnCount(next.columns.length + 1);
      next.columns.push({
        id: change.id,
        name: change.name,
        type: change.type,
        options: change.options
      });
      break;
    case 'rename_column':
      columnById(next, change.columnId).name = change.name;
      break;
    case 'change_column_type': {
      const column = columnById(next, change.columnId);
      column.type = change.type;
      column.options = change.options;
      break;
    }
    case 'replace_select_options': {
      const column = columnById(next, change.columnId);
      if (column.type !== 'select') {
        throw AppError.validation('Only select columns can have options.');
      }
      column.options = change.options;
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
