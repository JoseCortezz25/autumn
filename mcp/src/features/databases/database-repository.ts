import type { Database as Storage } from 'bun:sqlite';
import { AppError } from '../../shared/app-error';
import { MAX_DATABASES_PER_HOST } from '../../shared/contract';
import { normalizeLinkKey } from '../notes/note-links';
import type { Note, NoteId } from '../notes/note-domain';
import type { NoteRow } from '../notes/note-repository';
import {
  NOTE_COLUMNS,
  isSelfOrDescendant,
  toNote
} from '../notes/note-repository';
import type {
  Column,
  ColumnId,
  Database as DatabaseRecord,
  DatabaseId,
  SchemaChange
} from './database-domain';
import {
  DEFAULT_OPTION_COLOR,
  applySchemaChange,
  columnTypeFromStored,
  decodeView,
  optionColorFromStored
} from './database-domain';

/** Persistence row of `databases`; never leaves this module. */
interface DatabaseRow {
  id: string;
  host_note_id: string;
  name: string;
  schema: string;
  schema_version: number;
  view: string;
  view_version: number;
  created_at: number;
  updated_at: number;
}

const DATABASE_COLUMNS =
  'id, host_note_id, name, schema, schema_version, view, view_version, created_at, updated_at';

/**
 * On-disk shape of one column inside `databases.schema` (matches the Rust
 * core). Option colors sit beside the plain name list; an option without an
 * entry is `default`.
 */
interface StoredColumn {
  id: string;
  name: string;
  type: string;
  options?: string[];
  optionColors?: Record<string, string>;
}

export interface NewDatabase {
  id: DatabaseId;
  hostNoteId: string;
  name: string;
  columns: Column[];
  now: number;
}

export interface NewRow {
  id: NoteId;
  databaseId: DatabaseId;
  title: string;
  now: number;
}

/** A database as listed across the workspace (no columns). */
export interface DatabaseSummary {
  id: DatabaseId;
  name: string;
  hostNoteId: string;
  hostTitle: string;
  schemaVersion: number;
  columnCount: number;
}

interface DatabaseSummaryRow extends Omit<
  DatabaseRow,
  'view' | 'view_version'
> {
  host_title: string;
}

export interface DatabaseWithRows {
  database: DatabaseRecord;
  rows: Note[];
}

export type CreateDatabaseOutcome =
  | { kind: 'created'; database: DatabaseRecord }
  | { kind: 'host_not_found' }
  | { kind: 'limit_reached' };

export type CreateRowOutcome =
  { kind: 'created'; note: Note } | { kind: 'database_not_found' };

export type RowWriteOutcome =
  | { kind: 'updated'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'version_mismatch' };

export type MoveRowOutcome =
  | { kind: 'moved'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'version_mismatch' }
  | { kind: 'database_not_found' }
  | { kind: 'into_own_descendant' };

/** Side of the anchor row a reordered row lands on. */
export type RowPlacement = 'before' | 'after';

export type ReorderRowOutcome =
  | { kind: 'reordered'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'version_mismatch' }
  | { kind: 'anchor_not_found' };

export type UnlinkRowOutcome =
  | { kind: 'unlinked'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'version_mismatch' }
  | { kind: 'not_a_row' };

export type SchemaWriteOutcome =
  | { kind: 'updated'; database: DatabaseRecord }
  | { kind: 'not_found' }
  | { kind: 'version_mismatch' };

function corruptSchema(): AppError {
  return AppError.storage('A stored database schema is invalid.');
}

function encodeSchema(columns: Column[]): string {
  const stored: StoredColumn[] = columns.map(column => {
    const entry: StoredColumn = {
      id: column.id,
      name: column.name,
      type: column.type
    };
    if (column.options.length > 0) {
      entry.options = column.options;
    }
    const colors = Object.entries(column.optionColors).filter(
      ([name, color]) =>
        column.options.includes(name) && color !== DEFAULT_OPTION_COLOR
    );
    if (colors.length > 0) {
      entry.optionColors = Object.fromEntries(colors);
    }
    return entry;
  });
  return JSON.stringify(stored);
}

/**
 * Decodes the stored schema. A type this build does not know (written by a
 * newer build) is kept as an unsupported type instead of failing.
 */
function decodeSchema(raw: string): Column[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw corruptSchema();
  }
  if (!Array.isArray(parsed)) {
    throw corruptSchema();
  }
  return parsed.map((entry: unknown): Column => {
    if (typeof entry !== 'object' || entry === null) {
      throw corruptSchema();
    }
    const stored = entry as Partial<StoredColumn>;
    if (
      typeof stored.id !== 'string' ||
      typeof stored.name !== 'string' ||
      typeof stored.type !== 'string'
    ) {
      throw corruptSchema();
    }
    const options = stored.options ?? [];
    const storedColors: Record<string, unknown> =
      typeof stored.optionColors === 'object' && stored.optionColors !== null
        ? stored.optionColors
        : {};
    return {
      id: stored.id as ColumnId,
      name: stored.name,
      type: columnTypeFromStored(stored.type),
      options,
      optionColors: Object.fromEntries(
        options.map(option => [
          option,
          optionColorFromStored(
            Object.hasOwn(storedColors, option)
              ? storedColors[option]
              : undefined
          )
        ])
      )
    };
  });
}

function toDatabase(row: DatabaseRow): DatabaseRecord {
  const columns = decodeSchema(row.schema);
  return {
    id: row.id as DatabaseId,
    hostNoteId: row.host_note_id,
    name: row.name,
    columns,
    schemaVersion: row.schema_version,
    view: decodeView(row.view, columns),
    viewVersion: row.view_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * SQLite adapter for databases. Mirrors `SqliteDatabaseRepository` in the Rust
 * core: every mutation is one `BEGIN IMMEDIATE` transaction that checks its
 * invariants and guards on the stored version.
 */
export class DatabaseRepository {
  readonly #database: Storage;

  constructor(database: Storage) {
    this.#database = database;
  }

  create(input: NewDatabase): CreateDatabaseOutcome {
    const run = this.#database.transaction((): CreateDatabaseOutcome => {
      if (!this.#noteExists(input.hostNoteId)) {
        return { kind: 'host_not_found' };
      }
      const existing = this.#database
        .query<{ count: number }, [string]>(
          'SELECT COUNT(*) AS count FROM databases WHERE host_note_id = ?'
        )
        .get(input.hostNoteId);
      if ((existing?.count ?? 0) >= MAX_DATABASES_PER_HOST) {
        return { kind: 'limit_reached' };
      }
      this.#database
        .query(
          'INSERT INTO databases (id, host_note_id, name, schema, created_at, updated_at) ' +
            'VALUES (?1, ?2, ?3, ?4, ?5, ?5)'
        )
        .run(
          input.id,
          input.hostNoteId,
          input.name,
          encodeSchema(input.columns),
          input.now
        );
      return { kind: 'created', database: this.#loadDatabaseOrThrow(input.id) };
    });
    return run.immediate();
  }

  /** Every database in the workspace, ordered by name (case-insensitive) then id. */
  list(): DatabaseSummary[] {
    return this.#database
      .query<DatabaseSummaryRow, []>(
        'SELECT d.id, d.host_note_id, d.name, d.schema, d.schema_version, ' +
          'd.created_at, d.updated_at, n.title AS host_title ' +
          'FROM databases d JOIN notes n ON n.id = d.host_note_id ' +
          'ORDER BY d.name COLLATE NOCASE ASC, d.id ASC'
      )
      .all()
      .map(row => ({
        id: row.id as DatabaseId,
        name: row.name,
        hostNoteId: row.host_note_id,
        hostTitle: row.host_title,
        schemaVersion: row.schema_version,
        columnCount: decodeSchema(row.schema).length
      }));
  }

  get(id: DatabaseId): DatabaseRecord | null {
    return this.#loadDatabase(id);
  }

  /**
   * The database and its rows, read in one snapshot. Rows are in their manual
   * order (`row_position`, then creation order), like the Rust core
   * (contract §10.5).
   */
  getWithRows(id: DatabaseId): DatabaseWithRows | null {
    const run = this.#database.transaction((): DatabaseWithRows | null => {
      const database = this.#loadDatabase(id);
      if (database === null) {
        return null;
      }
      const rows = this.#database
        .query<NoteRow, [string]>(
          `SELECT ${NOTE_COLUMNS} FROM notes WHERE database_id = ? ` +
            'ORDER BY row_position ASC, created_at ASC, id ASC'
        )
        .all(id)
        .map(toNote);
      return { database, rows };
    });
    return run.deferred();
  }

  createRow(row: NewRow): CreateRowOutcome {
    const run = this.#database.transaction((): CreateRowOutcome => {
      const host = this.#hostOf(row.databaseId);
      if (host === null) {
        return { kind: 'database_not_found' };
      }
      this.#database
        .query(
          'INSERT INTO notes (id, title, title_key, content, parent_id, database_id, properties, ' +
            'version, created_at, updated_at, row_position) ' +
            "VALUES (?1, ?2, ?3, '', ?4, ?5, '{}', 1, ?6, ?6, ?7)"
        )
        .run(
          row.id,
          row.title,
          normalizeLinkKey(row.title),
          host,
          row.databaseId,
          row.now,
          this.#nextRowPosition(row.databaseId)
        );
      return { kind: 'created', note: this.#loadNoteOrThrow(row.id) };
    });
    return run.immediate();
  }

  /** Writes the full `properties` object guarded by `expectedVersion`. */
  updateRowProperties(
    id: NoteId,
    expectedVersion: number,
    databaseId: DatabaseId,
    properties: Record<string, unknown>,
    now: number
  ): RowWriteOutcome {
    const run = this.#database.transaction((): RowWriteOutcome => {
      const current = this.#loadNote(id);
      if (current === null) {
        return { kind: 'note_not_found' };
      }
      if (
        current.version !== expectedVersion ||
        current.databaseId !== databaseId
      ) {
        return { kind: 'version_mismatch' };
      }
      const changed = this.#database
        .query(
          'UPDATE notes SET properties = ?2, version = version + 1, updated_at = ?3 ' +
            'WHERE id = ?1 AND version = ?4 AND database_id = ?5'
        )
        .run(
          id,
          JSON.stringify(properties),
          now,
          expectedVersion,
          databaseId
        ).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      return { kind: 'updated', note: this.#loadNoteOrThrow(id) };
    });
    return run.immediate();
  }

  moveRow(
    id: NoteId,
    expectedVersion: number,
    target: DatabaseId,
    now: number
  ): MoveRowOutcome {
    const run = this.#database.transaction((): MoveRowOutcome => {
      const current = this.#loadNote(id);
      if (current === null) {
        return { kind: 'note_not_found' };
      }
      if (current.version !== expectedVersion) {
        return { kind: 'version_mismatch' };
      }
      const host = this.#hostOf(target);
      if (host === null) {
        return { kind: 'database_not_found' };
      }
      if (isSelfOrDescendant(this.#database, host, id)) {
        return { kind: 'into_own_descendant' };
      }
      this.#reparentOrdinaryChildren(id, current.parentId);
      // A moved-in row goes last in the target's manual order.
      const rowPosition =
        current.databaseId === target ? null : this.#nextRowPosition(target);
      const changed = this.#database
        .query(
          'UPDATE notes SET parent_id = ?2, database_id = ?3, version = version + 1, ' +
            'updated_at = ?4, row_position = COALESCE(?6, row_position) ' +
            'WHERE id = ?1 AND version = ?5'
        )
        .run(id, host, target, now, expectedVersion, rowPosition).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      return { kind: 'moved', note: this.#loadNoteOrThrow(id) };
    });
    return run.immediate();
  }

  /**
   * Places a row before or after another row of the same database and
   * renumbers the database `0..n`. Guarded by `expectedVersion` and membership;
   * changes neither `version` nor `updated_at` (ordering is not an edit).
   */
  reorderRow(
    id: NoteId,
    databaseId: DatabaseId,
    expectedVersion: number,
    anchorId: NoteId,
    placement: RowPlacement
  ): ReorderRowOutcome {
    const run = this.#database.transaction((): ReorderRowOutcome => {
      const current = this.#loadNote(id);
      if (current === null) {
        return { kind: 'note_not_found' };
      }
      if (
        current.version !== expectedVersion ||
        current.databaseId !== databaseId
      ) {
        return { kind: 'version_mismatch' };
      }
      const ordered = this.#database
        .query<{ id: string }, [string, string]>(
          'SELECT id FROM notes WHERE database_id = ?1 AND id <> ?2 ' +
            'ORDER BY row_position ASC, created_at ASC, id ASC'
        )
        .all(databaseId, id)
        .map(row => row.id);
      const anchorIndex = ordered.indexOf(anchorId);
      if (anchorIndex < 0) {
        return { kind: 'anchor_not_found' };
      }
      ordered.splice(
        placement === 'before' ? anchorIndex : anchorIndex + 1,
        0,
        id
      );
      const update = this.#database.query(
        'UPDATE notes SET row_position = ?2 WHERE id = ?1 AND row_position <> ?2'
      );
      ordered.forEach((rowId, position) => update.run(rowId, position));
      return { kind: 'reordered', note: this.#loadNoteOrThrow(id) };
    });
    return run.immediate();
  }

  unlinkRow(
    id: NoteId,
    expectedVersion: number,
    now: number
  ): UnlinkRowOutcome {
    const run = this.#database.transaction((): UnlinkRowOutcome => {
      const current = this.#loadNote(id);
      if (current === null) {
        return { kind: 'note_not_found' };
      }
      if (current.version !== expectedVersion) {
        return { kind: 'version_mismatch' };
      }
      if (current.databaseId === null) {
        return { kind: 'not_a_row' };
      }
      this.#reparentOrdinaryChildren(id, current.parentId);
      const changed = this.#database
        .query(
          'UPDATE notes SET database_id = NULL, version = version + 1, updated_at = ?2 ' +
            'WHERE id = ?1 AND version = ?3 AND database_id IS NOT NULL'
        )
        .run(id, now, expectedVersion).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      return { kind: 'unlinked', note: this.#loadNoteOrThrow(id) };
    });
    return run.immediate();
  }

  /** Position that lists a row last in its database. */
  #nextRowPosition(databaseId: DatabaseId): number {
    const row = this.#database
      .query<{ max: number | null }, [string]>(
        'SELECT MAX(row_position) AS max FROM notes WHERE database_id = ?'
      )
      .get(databaseId);
    return row?.max === null || row?.max === undefined ? 0 : row.max + 1;
  }

  /** Rows survive: `ON DELETE SET NULL` turns them into ordinary pages. */

  delete(id: DatabaseId): boolean {
    const run = this.#database.transaction(
      (): boolean =>
        this.#database.query('DELETE FROM databases WHERE id = ?').run(id)
          .changes > 0
    );
    return run.immediate();
  }

  /**
   * Applies one schema change guarded by `expectedSchemaVersion`. A change that
   * throws rolls the whole transaction back.
   */
  changeSchema(
    id: DatabaseId,
    expectedSchemaVersion: number,
    change: SchemaChange,
    now: number
  ): SchemaWriteOutcome {
    const run = this.#database.transaction((): SchemaWriteOutcome => {
      const current = this.#loadDatabase(id);
      if (current === null) {
        return { kind: 'not_found' };
      }
      if (current.schemaVersion !== expectedSchemaVersion) {
        return { kind: 'version_mismatch' };
      }
      const next = applySchemaChange(current, change);
      if (change.kind === 'rename_select_option' && change.from !== change.to) {
        this.#renameOptionValues(
          id,
          change.columnId,
          change.from,
          change.to,
          now
        );
      }
      const changed = this.#database
        .query(
          'UPDATE databases SET name = ?2, schema = ?3, schema_version = ?4, updated_at = ?5 ' +
            'WHERE id = ?1 AND schema_version = ?6'
        )
        .run(
          id,
          next.name,
          encodeSchema(next.columns),
          next.schemaVersion,
          now,
          expectedSchemaVersion
        ).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      return { kind: 'updated', database: this.#loadDatabaseOrThrow(id) };
    });
    return run.immediate();
  }

  /**
   * Gives every row of `databaseId` whose `columnId` value is `from` the value
   * `to`, bumping its version. Runs inside the caller's transaction.
   */
  #renameOptionValues(
    databaseId: DatabaseId,
    columnId: ColumnId,
    from: string,
    to: string,
    now: number
  ): void {
    const rows = this.#database
      .query<{ id: string; properties: string }, [string]>(
        'SELECT id, properties FROM notes WHERE database_id = ?'
      )
      .all(databaseId);
    const update = this.#database.query(
      'UPDATE notes SET properties = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1'
    );
    for (const row of rows) {
      let properties: unknown;
      try {
        properties = JSON.parse(row.properties);
      } catch {
        continue;
      }
      if (
        typeof properties !== 'object' ||
        properties === null ||
        Array.isArray(properties)
      ) {
        continue;
      }
      const values = properties as Record<string, unknown>;
      if (!Object.hasOwn(values, columnId) || values[columnId] !== from) {
        continue;
      }
      update.run(row.id, JSON.stringify({ ...values, [columnId]: to }), now);
    }
  }

  /** Moves ordinary child pages (not rows) of `rowId` under `newParent`. */
  #reparentOrdinaryChildren(rowId: NoteId, newParent: NoteId | null): void {
    this.#database
      .query(
        'UPDATE notes SET parent_id = ?2 WHERE parent_id = ?1 AND database_id IS NULL'
      )
      .run(rowId, newParent);
  }

  #hostOf(databaseId: string): NoteId | null {
    const row = this.#database
      .query<{ host_note_id: string }, [string]>(
        'SELECT host_note_id FROM databases WHERE id = ?'
      )
      .get(databaseId);
    return row === null ? null : (row.host_note_id as NoteId);
  }

  #noteExists(noteId: string): boolean {
    return (
      this.#database
        .query<{ found: number }, [string]>(
          'SELECT 1 AS found FROM notes WHERE id = ?'
        )
        .get(noteId) !== null
    );
  }

  #loadDatabase(id: string): DatabaseRecord | null {
    const row = this.#database
      .query<DatabaseRow, [string]>(
        `SELECT ${DATABASE_COLUMNS} FROM databases WHERE id = ?`
      )
      .get(id);
    return row === null ? null : toDatabase(row);
  }

  #loadDatabaseOrThrow(id: string): DatabaseRecord {
    const database = this.#loadDatabase(id);
    if (database === null) {
      throw new Error(
        'A database written in this transaction could not be read back.'
      );
    }
    return database;
  }

  #loadNote(id: string): Note | null {
    const row = this.#database
      .query<NoteRow, [string]>(
        `SELECT ${NOTE_COLUMNS} FROM notes WHERE id = ?`
      )
      .get(id);
    return row === null ? null : toNote(row);
  }

  #loadNoteOrThrow(id: string): Note {
    const note = this.#loadNote(id);
    if (note === null) {
      throw new Error(
        'A note written in this transaction could not be read back.'
      );
    }
    return note;
  }
}
