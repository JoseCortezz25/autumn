import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/app-error';
import { nowMillis } from '../../shared/clock';
import { MAX_DATABASES_PER_HOST } from '../../shared/contract';
import type { Note, NoteId } from '../notes/note-domain';
import { parseNoteId, parseNoteTitleOrDefault } from '../notes/note-domain';
import type { NoteRepository } from '../notes/note-repository';
import type {
  DatabaseRepository,
  DatabaseSummary,
  RowPlacement
} from './database-repository';
import {
  type Column,
  type ColumnId,
  type Database,
  type DatabaseId,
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
  resolveOptionColors,
  validateColumnCount,
  validatePropertyValue
} from './database-domain';

/** Column definition as received from the caller (ids are assigned here). */
export interface ColumnDefinition {
  name: string;
  type: string;
  options?: string[] | null;
}

/** A row with the ids of the columns whose stored value does not fit. */
export interface DatabaseRow {
  note: Note;
  invalidColumnIds: string[];
}

export interface DatabaseRowsSnapshot {
  database: Database;
  rows: DatabaseRow[];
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

export function createDatabase(
  repository: DatabaseRepository,
  hostNoteId: string,
  name: string,
  columns: ColumnDefinition[]
): Database {
  const host = parseNoteId(hostNoteId);
  const databaseName = parseDatabaseName(name);
  validateColumnCount(columns.length);
  const parsed: Column[] = columns.map(column => {
    const columnName = parseColumnName(column.name);
    const { type, options } = parseTypeAndOptions(column.type, column.options);
    return {
      id: randomUUID() as ColumnId,
      name: columnName,
      type,
      options,
      optionColors: resolveOptionColors(options, {}, {})
    };
  });
  const outcome = repository.create({
    id: randomUUID() as DatabaseId,
    hostNoteId: host,
    name: databaseName,
    columns: parsed,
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

export function listDatabaseRows(
  repository: DatabaseRepository,
  databaseId: string
): DatabaseRowsSnapshot {
  const id = parseDatabaseId(databaseId);
  const snapshot = repository.getWithRows(id);
  if (snapshot === null) {
    throw databaseNotFound();
  }
  return {
    database: snapshot.database,
    rows: snapshot.rows.map(note => ({
      note,
      invalidColumnIds: invalidColumnIds(snapshot.database, note.properties)
    }))
  };
}

export function createDatabaseRow(
  repository: DatabaseRepository,
  databaseId: string,
  title: string | undefined
): Note {
  const id = parseDatabaseId(databaseId);
  const rowTitle = parseNoteTitleOrDefault(title);
  const outcome = repository.createRow({
    id: randomUUID() as NoteId,
    databaseId: id,
    title: rowTitle,
    now: nowMillis()
  });
  if (outcome.kind === 'database_not_found') {
    throw databaseNotFound();
  }
  return outcome.note;
}

/**
 * Property patch: a value sets its column (validated against the schema), `null`
 * clears it. Keys that are not columns of the row's database are rejected; stored
 * values of other keys are kept untouched.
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
  const properties: Record<string, unknown> = { ...note.properties };
  for (const [key, value] of Object.entries(patch)) {
    const column = database.columns.find(candidate => candidate.id === key);
    if (column === undefined) {
      throw AppError.validation(
        'The property is not a column of this database.'
      );
    }
    if (!isWritableColumnType(column.type)) {
      // Computed (created/last edited time) and unsupported columns: no value
      // can be set or cleared, so a leftover value stays untouched.
      throw AppError.validation(
        'This column is read-only and cannot be written.'
      );
    }
    if (value === null) {
      delete properties[key];
    } else {
      properties[key] = validatePropertyValue(column, value);
    }
  }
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
  if (!repository.delete(id)) {
    throw databaseNotFound();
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
  position: number | null | undefined = null
): Database {
  const columnName = parseColumnName(name);
  const { type, options: columnOptions } = parseTypeAndOptions(
    columnType,
    options
  );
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
  options: string[] | null | undefined
): Database {
  const { type, options: columnOptions } = parseTypeAndOptions(
    columnType,
    options
  );
  const change: SchemaChange = {
    kind: 'change_column_type',
    columnId: parseColumnId(columnId),
    type,
    options: columnOptions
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
