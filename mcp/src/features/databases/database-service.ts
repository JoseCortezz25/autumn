import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/app-error';
import { nowMillis } from '../../shared/clock';
import {
  MAX_DATABASES_PER_HOST,
  MAX_SEARCH_RESULTS
} from '../../shared/contract';
import type { Note, NoteId } from '../notes/note-domain';
import {
  parseMarkdownContent,
  parseNoteId,
  parseNoteTitleOrDefault,
  parseSearchQuery
} from '../notes/note-domain';
import type { NoteRepository } from '../notes/note-repository';
import { foldForSearch } from '../notes/note-snippet';
import type {
  DatabaseListPage,
  DatabaseRepository,
  DatabaseSummary,
  RowPlacement
} from './database-repository';
import {
  type Column,
  type ColumnId,
  type Database,
  type DatabaseId,
  type RowFilter,
  type SchemaChange,
  invalidColumnIds,
  isWritableColumnType,
  parseColumnId,
  parseColumnName,
  parseDatabaseId,
  parseDatabaseName,
  parseOptionColors,
  parseSelectOptionName,
  parseSelectOptions,
  parseTypeAndOptions,
  resolveColumnByIdOrName,
  resolveOptionColors,
  rowMatchesFilter,
  sortRowsByView,
  validateColumnCount,
  validatePropertyValue,
  validateViewUpdate
} from './database-domain';

/** Column definition as received from the caller (ids are assigned here). */
export interface ColumnDefinition {
  name: string;
  type: string;
  options?: string[] | null;
  optionColors?: Readonly<Record<string, string>> | null;
}

export interface ListDatabasesInput {
  hostNoteId?: string;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface ListDatabaseRowsInput {
  query?: string;
  filters?: RowFilter[];
  applyViewSort?: boolean;
  limit?: number;
  offset?: number;
}

export interface CreateDatabaseRowOptions {
  content?: string;
  properties?: Record<string, unknown>;
  anchorNoteId?: string;
  placement?: RowPlacement;
}

/** A row with the ids of the columns whose stored value does not fit. */
export interface DatabaseRow {
  note: Note;
  invalidColumnIds: string[];
}

export interface DatabaseRowsSnapshot {
  database: Database;
  rows: DatabaseRow[];
  total: number;
  hasMore: boolean;
}

function noteNotFound(): AppError {
  return AppError.notFound('The note does not exist.');
}

function databaseNotFound(): AppError {
  return AppError.notFound('The database does not exist.');
}

function notARow(): AppError {
  return AppError.validation('The note is not a database row.');
}

function versionConflict(): AppError {
  return AppError.conflict(
    'The note was changed elsewhere. Reload it before saving again.'
  );
}

function schemaConflict(): AppError {
  return AppError.conflict(
    'The database schema was changed elsewhere. Reload it before changing it again.'
  );
}

function intoOwnDescendant(): AppError {
  return AppError.validation(
    'A note cannot be moved into itself or into one of its descendants.'
  );
}

function assertExpectedVersion(expectedVersion: number): void {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw AppError.validation('The expected version is not valid.');
  }
}

function parseOptionalLimit(raw: number | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Number.isSafeInteger(raw) || raw < 1 || raw > MAX_SEARCH_RESULTS) {
    throw AppError.validation(
      `The limit must be an integer from 1 to ${MAX_SEARCH_RESULTS}.`
    );
  }
  return raw;
}

function parseOptionalOffset(raw: number | undefined): number {
  if (raw === undefined) {
    return 0;
  }
  if (!Number.isSafeInteger(raw) || raw < 0) {
    throw AppError.validation('The offset must be a non-negative integer.');
  }
  return raw;
}

function applyPropertyPatch(
  database: Database,
  base: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const properties: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const column = resolveColumnByIdOrName(database, key);
    if (!isWritableColumnType(column.type)) {
      throw AppError.validation(
        'This column is read-only and cannot be written.'
      );
    }
    if (value === null) {
      delete properties[column.id];
    } else {
      properties[column.id] = validatePropertyValue(column, value);
    }
  }
  return properties;
}

export function createDatabase(
  repository: DatabaseRepository,
  hostNoteId: string,
  name: string,
  columns: ColumnDefinition[],
  embedInHostNote = true
): Database {
  const host = parseNoteId(hostNoteId);
  const databaseName = parseDatabaseName(name);
  validateColumnCount(columns.length);
  const parsed: Column[] = columns.map(column => {
    const columnName = parseColumnName(column.name);
    const { type, options } = parseTypeAndOptions(column.type, column.options);
    const sentColors =
      type === 'select' ? parseOptionColors(options, column.optionColors) : {};
    return {
      id: randomUUID() as ColumnId,
      name: columnName,
      type,
      options,
      optionColors: resolveOptionColors(options, sentColors, {})
    };
  });
  const outcome = repository.create({
    id: randomUUID() as DatabaseId,
    hostNoteId: host,
    name: databaseName,
    columns: parsed,
    embedInHostNote,
    now: nowMillis()
  });
  switch (outcome.kind) {
    case 'created':
      return outcome.database;
    case 'host_not_found':
      throw AppError.notFound('The host note does not exist.');
    case 'limit_reached':
      throw AppError.validation(
        `A note can host at most ${MAX_DATABASES_PER_HOST} databases.`
      );
  }
}

/** Every database in the workspace, for move targets across hosts. */
export function listDatabases(
  repository: DatabaseRepository
): DatabaseSummary[] {
  return repository.list();
}

export function listDatabasesPage(
  repository: DatabaseRepository,
  input: ListDatabasesInput = {}
): DatabaseListPage {
  const hostNoteId =
    input.hostNoteId !== undefined ? parseNoteId(input.hostNoteId) : undefined;
  const query =
    input.query !== undefined ? parseSearchQuery(input.query) : undefined;
  return repository.listFiltered({
    hostNoteId,
    query,
    limit: parseOptionalLimit(input.limit),
    offset: parseOptionalOffset(input.offset)
  });
}

export function getDatabase(
  repository: DatabaseRepository,
  databaseId: string
): Database {
  const id = parseDatabaseId(databaseId);
  const database = repository.get(id);
  if (database === null) {
    throw databaseNotFound();
  }
  return database;
}

function rowMatchesQuery(row: Note, foldedTokens: readonly string[]): boolean {
  if (foldedTokens.length === 0) {
    return true;
  }
  const propText = Object.values(row.properties)
    .filter(
      value =>
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
    )
    .map(String)
    .join(' ');
  const haystack = foldForSearch(`${row.title} ${row.content} ${propText}`);
  return foldedTokens.every(token => haystack.includes(token));
}

export function listDatabaseRows(
  repository: DatabaseRepository,
  databaseId: string,
  input: ListDatabaseRowsInput = {}
): DatabaseRowsSnapshot {
  const id = parseDatabaseId(databaseId);
  const limit = parseOptionalLimit(input.limit);
  const offset = parseOptionalOffset(input.offset);
  const parsedQuery =
    input.query !== undefined ? parseSearchQuery(input.query) : '';
  const foldedTokens =
    parsedQuery === ''
      ? []
      : foldForSearch(parsedQuery)
          .split(/\s+/)
          .filter(token => token.length > 0);

  const snapshot = repository.getWithRows(id);
  if (snapshot === null) {
    throw databaseNotFound();
  }
  let rows = snapshot.rows;
  if (input.filters !== undefined && input.filters.length > 0) {
    const filters = input.filters;
    rows = rows.filter(row =>
      filters.every(filter => rowMatchesFilter(snapshot.database, row, filter))
    );
  }
  if (foldedTokens.length > 0) {
    rows = rows.filter(row => rowMatchesQuery(row, foldedTokens));
  }
  if (input.applyViewSort === true) {
    rows = sortRowsByView(snapshot.database, rows);
  }
  const total = rows.length;
  const page =
    limit !== undefined
      ? rows.slice(offset, offset + limit)
      : offset > 0
        ? rows.slice(offset)
        : rows;
  return {
    database: snapshot.database,
    rows: page.map(note => ({
      note,
      invalidColumnIds: invalidColumnIds(snapshot.database, note.properties)
    })),
    total,
    hasMore: offset + page.length < total
  };
}

export function createDatabaseRow(
  repository: DatabaseRepository,
  databaseId: string,
  title: string | undefined,
  options: CreateDatabaseRowOptions = {}
): Note {
  const id = parseDatabaseId(databaseId);
  const rowTitle = parseNoteTitleOrDefault(title);
  const content =
    options.content !== undefined ? parseMarkdownContent(options.content) : '';
  const anchorNoteId =
    options.anchorNoteId !== undefined
      ? parseNoteId(options.anchorNoteId)
      : undefined;
  let properties: Record<string, unknown> = {};
  if (
    options.properties !== undefined &&
    Object.keys(options.properties).length > 0
  ) {
    const database = repository.get(id);
    if (database === null) {
      throw databaseNotFound();
    }
    properties = applyPropertyPatch(database, {}, options.properties);
  }
  const outcome = repository.createRow({
    id: randomUUID() as NoteId,
    databaseId: id,
    title: rowTitle,
    content,
    properties,
    anchorNoteId,
    placement: options.placement,
    now: nowMillis()
  });
  switch (outcome.kind) {
    case 'created':
      return outcome.note;
    case 'database_not_found':
      throw databaseNotFound();
    case 'anchor_not_found':
      throw AppError.notFound('The anchor row is not a row of this database.');
  }
}

/**
 * Property patch: a value sets its column (validated against the schema), `null`
 * clears it. Keys may be column ids or unambiguous column names. Keys that are
 * not columns of the row's database are rejected; stored values of other keys
 * are kept untouched.
 */
export function updateRowProperties(
  notes: NoteRepository,
  databases: DatabaseRepository,
  noteId: string,
  patch: Record<string, unknown>,
  expectedVersion: number
): Note {
  const id = parseNoteId(noteId);
  assertExpectedVersion(expectedVersion);
  const note = notes.get(id);
  if (note === null) {
    throw noteNotFound();
  }
  if (note.databaseId === null) {
    throw notARow();
  }
  if (note.version !== expectedVersion) {
    throw versionConflict();
  }
  const databaseId = note.databaseId;
  const database = databases.get(databaseId);
  if (database === null) {
    throw databaseNotFound();
  }
  const properties = applyPropertyPatch(database, note.properties, patch);
  const outcome = databases.updateRowProperties(
    id,
    expectedVersion,
    databaseId,
    properties,
    nowMillis()
  );
  switch (outcome.kind) {
    case 'updated':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw versionConflict();
  }
}

export function moveRowToDatabase(
  repository: DatabaseRepository,
  noteId: string,
  targetDatabaseId: string,
  expectedVersion: number
): Note {
  const id = parseNoteId(noteId);
  const target = parseDatabaseId(targetDatabaseId);
  assertExpectedVersion(expectedVersion);
  const outcome = repository.moveRow(id, expectedVersion, target, nowMillis());
  switch (outcome.kind) {
    case 'moved':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw versionConflict();
    case 'database_not_found':
      throw databaseNotFound();
    case 'into_own_descendant':
      throw intoOwnDescendant();
  }
}

/**
 * Moves a row before or after another row of its database (contract §10.5).
 * Guarded by `expectedVersion` and membership (a row that left the database is
 * `conflict`); neither `version` nor `updated_at` change.
 */
export function reorderDatabaseRow(
  repository: DatabaseRepository,
  databaseId: string,
  noteId: string,
  expectedVersion: number,
  anchorNoteId: string,
  placement: RowPlacement
): Note {
  const database = parseDatabaseId(databaseId);
  const id = parseNoteId(noteId);
  assertExpectedVersion(expectedVersion);
  const anchor = parseNoteId(anchorNoteId);
  if (anchor === id) {
    throw AppError.validation('A row cannot be placed next to itself.');
  }
  const outcome = repository.reorderRow(
    id,
    database,
    expectedVersion,
    anchor,
    placement
  );
  switch (outcome.kind) {
    case 'reordered':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw versionConflict();
    case 'anchor_not_found':
      throw AppError.notFound('The anchor row is not a row of this database.');
  }
}

export function unlinkRow(
  repository: DatabaseRepository,
  noteId: string,
  expectedVersion: number
): Note {
  const id = parseNoteId(noteId);
  assertExpectedVersion(expectedVersion);
  const outcome = repository.unlinkRow(id, expectedVersion, nowMillis());
  switch (outcome.kind) {
    case 'unlinked':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw versionConflict();
    case 'not_a_row':
      throw notARow();
  }
}

/** Removes the database; its rows stay as ordinary pages under their host. */
export function deleteDatabase(
  repository: DatabaseRepository,
  databaseId: string
): void {
  const id = parseDatabaseId(databaseId);
  if (!repository.delete(id, nowMillis())) {
    throw databaseNotFound();
  }
}

export function updateDatabaseView(
  repository: DatabaseRepository,
  databaseId: string,
  expectedViewVersion: number,
  hiddenColumnIds?: string[],
  sort?: { key: string; direction: string } | null
): Database {
  const id = parseDatabaseId(databaseId);
  assertExpectedVersion(expectedViewVersion);
  if (hiddenColumnIds === undefined && sort === undefined) {
    throw AppError.validation('Provide `hiddenColumnIds`, `sort`, or both.');
  }
  const current = repository.get(id);
  if (current === null) {
    throw databaseNotFound();
  }
  if (current.viewVersion !== expectedViewVersion) {
    throw AppError.conflict(
      'The database view was changed elsewhere. Reload it before changing it again.'
    );
  }
  const nextView = validateViewUpdate(current, hiddenColumnIds, sort);
  const outcome = repository.updateView(
    id,
    expectedViewVersion,
    nextView,
    nowMillis()
  );
  switch (outcome.kind) {
    case 'updated':
      return outcome.database;
    case 'not_found':
      throw databaseNotFound();
    case 'version_mismatch':
      throw AppError.conflict(
        'The database view was changed elsewhere. Reload it before changing it again.'
      );
  }
}

/** Applies one schema change under the optimistic `schemaVersion` guard. */
function changeSchema(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  change: SchemaChange
): Database {
  const id = parseDatabaseId(databaseId);
  assertExpectedVersion(expectedSchemaVersion);
  const outcome = repository.changeSchema(
    id,
    expectedSchemaVersion,
    change,
    nowMillis()
  );
  switch (outcome.kind) {
    case 'updated':
      return outcome.database;
    case 'not_found':
      throw databaseNotFound();
    case 'version_mismatch':
      throw schemaConflict();
  }
}

/**
 * Adds a column with a server-generated id. `position` is its index (0 =
 * first, at most the current column count); omitted or `null` appends it.
 */
export function addDatabaseColumn(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  name: string,
  columnType: string,
  options: string[] | null | undefined,
  position: number | null | undefined = null,
  optionColors?: Readonly<Record<string, string>> | null
): Database {
  const columnName = parseColumnName(name);
  const { type, options: columnOptions } = parseTypeAndOptions(
    columnType,
    options
  );
  const parsedColors =
    type === 'select' ? parseOptionColors(columnOptions, optionColors) : {};
  if (
    position !== null &&
    position !== undefined &&
    (!Number.isSafeInteger(position) || position < 0)
  ) {
    throw AppError.validation('The column position is out of range.');
  }
  return changeSchema(repository, databaseId, expectedSchemaVersion, {
    kind: 'add_column',
    id: randomUUID() as ColumnId,
    name: columnName,
    type,
    options: columnOptions,
    optionColors: parsedColors,
    position: position ?? null
  });
}

export function renameDatabaseColumn(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnId: string,
  name: string
): Database {
  const change: SchemaChange = {
    kind: 'rename_column',
    columnId: parseColumnId(columnId),
    name: parseColumnName(name)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

/** Any type to any type. Existing values are kept raw and reported when they do not fit. */
export function changeDatabaseColumnType(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnId: string,
  columnType: string,
  options: string[] | null | undefined,
  optionColors?: Readonly<Record<string, string>> | null
): Database {
  const { type, options: columnOptions } = parseTypeAndOptions(
    columnType,
    options
  );
  const parsedColors =
    type === 'select' ? parseOptionColors(columnOptions, optionColors) : {};
  const change: SchemaChange = {
    kind: 'change_column_type',
    columnId: parseColumnId(columnId),
    type,
    options: columnOptions,
    optionColors: parsedColors
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

/**
 * Replaces the option list of a select column. Removed options do not delete
 * values. `optionColors` maps option names to colors; an option it does not
 * name keeps its current color (`default` when new).
 */
export function updateDatabaseColumnOptions(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnId: string,
  options: string[],
  optionColors?: Readonly<Record<string, string>> | null
): Database {
  const names = parseSelectOptions(options);
  const change: SchemaChange = {
    kind: 'replace_select_options',
    columnId: parseColumnId(columnId),
    options: names,
    optionColors: parseOptionColors(names, optionColors)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

/**
 * Renames one option of a select column (keeping its color) and, in the same
 * transaction, gives every row that held the old name the new one.
 */
export function renameDatabaseSelectOption(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnId: string,
  name: string,
  newName: string
): Database {
  const change: SchemaChange = {
    kind: 'rename_select_option',
    columnId: parseColumnId(columnId),
    from: name,
    to: parseSelectOptionName(newName)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

/** Removes the column from the schema. Row values stay in `properties`, untouched. */
export function deleteDatabaseColumn(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnId: string
): Database {
  const change: SchemaChange = {
    kind: 'delete_column',
    columnId: parseColumnId(columnId)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

export function reorderDatabaseColumns(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  columnIds: string[]
): Database {
  const change: SchemaChange = {
    kind: 'reorder_columns',
    columnIds: columnIds.map(parseColumnId)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}

export function renameDatabase(
  repository: DatabaseRepository,
  databaseId: string,
  expectedSchemaVersion: number,
  name: string
): Database {
  const change: SchemaChange = {
    kind: 'rename_database',
    name: parseDatabaseName(name)
  };
  return changeSchema(repository, databaseId, expectedSchemaVersion, change);
}
