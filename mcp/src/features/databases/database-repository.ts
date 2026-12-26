import type { Database as Storage } from 'bun:sqlite';
import { AppError } from '../../shared/app-error';
import {
  MAX_DATABASES_PER_HOST,
  MAX_NOTE_CONTENT_BYTES
} from '../../shared/contract';
import { utf8ByteLength } from '../../shared/text-rules';
import { indexedLinks, normalizeLinkKey } from '../notes/note-links';
import type { Note, NoteId } from '../notes/note-domain';
import { randomNoteIcon } from '../notes/note-domain';
import type { NoteRow } from '../notes/note-repository';
import {
  NOTE_COLUMNS,
  isSelfOrDescendant,
  toNote
} from '../notes/note-repository';
import { appendDatabaseFence, removeDatabaseFences } from './database-markers';
import type {
  Column,
  ColumnId,
  Database as DatabaseRecord,
  DatabaseId,
  DatabaseView,
  SchemaChange
} from './database-domain';
import {
  DEFAULT_OPTION_COLOR,
  applySchemaChange,
  columnTypeFromStored,
  decodeView,
  encodeView,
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
  embedInHostNote?: boolean;
  now: number;
}

export interface NewRow {
  id: NoteId;
  databaseId: DatabaseId;
  title: string;
  content?: string;
  properties?: Record<string, unknown>;
  anchorNoteId?: NoteId;
  placement?: RowPlacement;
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
  rowCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ListDatabasesQuery {
  hostNoteId?: NoteId;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface DatabaseListPage {
  databases: DatabaseSummary[];
  total: number;
  hasMore: boolean;
}

interface DatabaseSummaryRow extends Omit<
  DatabaseRow,
  'view' | 'view_version'
> {
  host_title: string;
  row_count: number;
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
  | { kind: 'created'; note: Note }
  | { kind: 'database_not_found' }
  | { kind: 'anchor_not_found' };

export type ViewWriteOutcome =
  | { kind: 'updated'; database: DatabaseRecord }
  | { kind: 'not_found' }
  | { kind: 'version_mismatch' };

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
      if (input.embedInHostNote !== false) {
        this.#rewriteHostContent(input.hostNoteId, input.now, content =>
          appendDatabaseFence(content, input.id)
        );
      }
      return { kind: 'created', database: this.#loadDatabaseOrThrow(input.id) };
    });
    return run.immediate();
  }

  /** Every database in the workspace, ordered by name (case-insensitive) then id. */
  list(): DatabaseSummary[] {
    return this.listFiltered({}).databases;
  }

  /** Databases filtered by optional host note, name/host search and pagination. */
  listFiltered(query: ListDatabasesQuery): DatabaseListPage {
    const run = this.#database.transaction((): DatabaseListPage => {
      const conditions: string[] = [];
      const params: (string | number)[] = [];
      if (query.hostNoteId !== undefined) {
        conditions.push('d.host_note_id = ?');
        params.push(query.hostNoteId);
      }
      if (query.query !== undefined && query.query !== '') {
        const escaped = `%${query.query.replace(/[%_\\]/g, ch => `\\${ch}`)}%`;
        conditions.push(
          "(d.name LIKE ? ESCAPE '\\' OR n.title LIKE ? ESCAPE '\\')"
        );
        params.push(escaped, escaped);
      }
      const where =
        conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
      const countRow = this.#database
        .query<{ total: number }, (string | number)[]>(
          'SELECT COUNT(*) AS total FROM databases d JOIN notes n ON n.id = d.host_note_id' +
            where
        )
        .get(...params);
      const total = countRow?.total ?? 0;
      const offset = query.offset ?? 0;
      let limitClause = '';
      const selectParams = [...params];
      if (query.limit !== undefined) {
        limitClause = ' LIMIT ? OFFSET ?';
        selectParams.push(query.limit, offset);
      } else if (offset > 0) {
        limitClause = ' LIMIT -1 OFFSET ?';
        selectParams.push(offset);
      }
      const databases = this.#database
        .query<DatabaseSummaryRow, (string | number)[]>(
          'SELECT d.id, d.host_note_id, d.name, d.schema, d.schema_version, ' +
            'd.created_at, d.updated_at, n.title AS host_title, ' +
            '(SELECT COUNT(*) FROM notes r WHERE r.database_id = d.id) AS row_count ' +
            'FROM databases d JOIN notes n ON n.id = d.host_note_id' +
            where +
            ' ORDER BY d.name COLLATE NOCASE ASC, d.id ASC' +
            limitClause
        )
        .all(...selectParams)
        .map(row => ({
          id: row.id as DatabaseId,
          name: row.name,
          hostNoteId: row.host_note_id,
          hostTitle: row.host_title,
          schemaVersion: row.schema_version,
          columnCount: decodeSchema(row.schema).length,
          rowCount: row.row_count,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        }));
      return {
        databases,
        total,
        hasMore: offset + databases.length < total
      };
    });
    return run.deferred();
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
      const existingOrder =
        row.anchorNoteId !== undefined
          ? this.#database
              .query<{ id: string }, [string]>(
                'SELECT id FROM notes WHERE database_id = ?1 ' +
                  'ORDER BY row_position ASC, created_at ASC, id ASC'
              )
              .all(row.databaseId)
              .map(entry => entry.id)
          : null;
      let anchorIndex = -1;
      if (existingOrder !== null && row.anchorNoteId !== undefined) {
        anchorIndex = existingOrder.indexOf(row.anchorNoteId);
        if (anchorIndex < 0) {
          return { kind: 'anchor_not_found' };
        }
      }
      const content = row.content ?? '';
      const properties = JSON.stringify(row.properties ?? {});
      const { icon, iconColor } = randomNoteIcon();
      this.#database
        .query(
          'INSERT INTO notes (id, title, title_key, content, parent_id, database_id, properties, ' +
            'version, created_at, updated_at, row_position, icon, icon_color) ' +
            'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8, ?9, ?10, ?11)'
        )
        .run(
          row.id,
          row.title,
          normalizeLinkKey(row.title),
          content,
          host,
          row.databaseId,
          properties,
          row.now,
          this.#nextRowPosition(row.databaseId),
          icon,
          iconColor
        );
      if (content !== '') {
        this.#writeLinkIndex(row.id, content);
      }
      if (existingOrder !== null && anchorIndex >= 0) {
        const placement = row.placement ?? 'after';
        existingOrder.splice(
          placement === 'before' ? anchorIndex : anchorIndex + 1,
          0,
          row.id
        );
        const update = this.#database.query(
          'UPDATE notes SET row_position = ?2 WHERE id = ?1 AND row_position <> ?2'
        );
        existingOrder.forEach((rowId, position) => update.run(rowId, position));
      }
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
  delete(id: DatabaseId, now: number): boolean {
    const run = this.#database.transaction((): boolean => {
      const host = this.#hostOf(id);
      if (host === null) {
        return false;
      }
      this.#rewriteHostContent(host, now, content =>
        removeDatabaseFences(content, id)
      );
      return (
        this.#database.query('DELETE FROM databases WHERE id = ?').run(id)
          .changes > 0
      );
    });
    return run.immediate();
  }

  /** Updates `databases.view` guarded by `expectedViewVersion`. */
  updateView(
    id: DatabaseId,
    expectedViewVersion: number,
    view: DatabaseView,
    now: number
  ): ViewWriteOutcome {
    const run = this.#database.transaction((): ViewWriteOutcome => {
      const current = this.#loadDatabase(id);
      if (current === null) {
        return { kind: 'not_found' };
      }
      if (current.viewVersion !== expectedViewVersion) {
        return { kind: 'version_mismatch' };
      }
      const changed = this.#database
        .query(
          'UPDATE databases SET view = ?2, view_version = view_version + 1, updated_at = ?3 ' +
            'WHERE id = ?1 AND view_version = ?4'
        )
        .run(id, encodeView(view), now, expectedViewVersion).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      return { kind: 'updated', database: this.#loadDatabaseOrThrow(id) };
    });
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

  #rewriteHostContent(
    hostNoteId: string,
    now: number,
    edit: (content: string) => string | null
  ): void {
    const row = this.#database
      .query<{ content: string }, [string]>(
        'SELECT content FROM notes WHERE id = ?'
      )
      .get(hostNoteId);
    const next = row === null ? null : edit(row.content);
    if (next === null || utf8ByteLength(next) > MAX_NOTE_CONTENT_BYTES) {
      return;
    }
    this.#database
      .query(
        'UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1'
      )
      .run(hostNoteId, next, now);
    this.#writeLinkIndex(hostNoteId, next);
  }

  #writeLinkIndex(noteId: string, content: string): void {
    this.#database
      .query('DELETE FROM note_links WHERE source_note_id = ?')
      .run(noteId);
    const insert = this.#database.query(
      'INSERT INTO note_links (source_note_id, position, target_title, target_key, alias) ' +
        'VALUES (?1, ?2, ?3, ?4, ?5)'
    );
    indexedLinks(content).forEach((link, position) => {
      insert.run(
        noteId,
        position,
        link.target,
        normalizeLinkKey(link.target),
        link.alias
      );
    });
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
