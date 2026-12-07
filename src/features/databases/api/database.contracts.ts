/** Wire contracts mirroring `src-tauri/src/features/databases/dto.rs` (camelCase). */

import type {
  NoteDto,
  NotePlacement
} from '@/features/notes/api/note.contracts';
import type { ColumnType } from '../model/column-value';

export interface ColumnDto {
  id: string;
  name: string;
  /** Wire string; one of `ColumnType`. */
  type: string;
  /** Present only for `select` columns: option names, in order. */
  options?: string[];
  /** Present only for `select` columns: the color of every option, by name. */
  optionColors?: Record<string, string>;
}

/** `key` is a column id, `title` or `createdAt`. */
export interface DatabaseSortDto {
  key: string;
  /** `ascending` or `descending`. */
  direction: string;
}

/**
 * Table view: hidden columns, the row sort (`null`: creation order) and the
 * resized columns (`title` or a column id to a width in CSS pixels).
 */
export interface DatabaseViewDto {
  hiddenColumnIds: string[];
  sort: DatabaseSortDto | null;
  columnWidths: Record<string, number>;
}

export interface DatabaseDto {
  id: string;
  hostNoteId: string;
  name: string;
  columns: ColumnDto[];
  /** Pass back as `expectedSchemaVersion` on every schema change. */
  schemaVersion: number;
  view: DatabaseViewDto;
  /** Pass back as `expectedViewVersion` on every view change. */
  viewVersion: number;
  createdAt: number;
  updatedAt: number;
}

/** A database as listed across the workspace (move targets; no columns). */
export interface DatabaseSummaryDto {
  id: string;
  name: string;
  hostNoteId: string;
  /** Title of the note that hosts the database. */
  hostTitle: string;
  schemaVersion: number;
  columnCount: number;
}

/** A row is a note; its values are keyed by column id. */
export interface DatabaseRowDto extends NoteDto {
  parentId: string | null;
  databaseId: string | null;
  properties: Record<string, unknown>;
  /** Columns whose stored value does not fit; the UI shows those cells empty. */
  invalidColumnIds: string[];
}

export interface DatabaseRowsDto {
  database: DatabaseDto;
  rows: DatabaseRowDto[];
}

export interface NewColumnRequest {
  name: string;
  type: ColumnType;
  options?: string[];
  /** Option name -> color for `options` (select only); unnamed ones are `default`. */
  optionColors?: Record<string, string>;
}

export interface CreateDatabaseRequest {
  hostNoteId: string;
  name: string;
  columns: NewColumnRequest[];
}

/** One table row: its title (the first cell) and the text column values. */
export interface TableRowRequest {
  title: string;
  /** Values in column order; fewer than the columns is fine, more is refused. */
  values: string[];
}

/** Creates a database, its text columns and its rows from a Markdown table. */
export interface CreateDatabaseFromTableRequest {
  hostNoteId: string;
  name: string;
  /** Text column names, in order; the title column is not one of them. */
  columns: string[];
  rows: TableRowRequest[];
}

/** A row of the same database and the side of it a row lands on. */
export interface RowAnchorRequest {
  noteId: string;
  placement: NotePlacement;
}

export interface CreateDatabaseRowRequest {
  databaseId: string;
  title?: string;
  /** Places the new row next to a row of the database; omitted appends it. */
  anchor?: RowAnchorRequest;
}

/** Moves a row in the database's manual order (no version bump). */
export interface ReorderDatabaseRowRequest {
  databaseId: string;
  noteId: string;
  expectedVersion: number;
  anchor: RowAnchorRequest;
}

/** 1 to `MAX_ROWS_PER_ACTION` distinct rows of one database. */
export interface DatabaseRowsRequest {
  databaseId: string;
  noteIds: string[];
}

export interface DeletedRowsDto {
  /** Rows actually deleted; rows already gone are left out. */
  deletedNoteIds: string[];
}

/** Rows one bulk row command accepts (`MAX_ROWS_PER_ACTION` in Rust). */
export const MAX_ROWS_PER_ACTION = 500;

export interface UpdateRowPropertiesRequest {
  noteId: string;
  /** `null` clears a value; keys must be column ids. */
  properties: Record<string, string | number | boolean | null>;
  expectedVersion: number;
}

export interface MoveRowToDatabaseRequest {
  noteId: string;
  targetDatabaseId: string;
  expectedVersion: number;
}

export interface UnlinkRowRequest {
  noteId: string;
  expectedVersion: number;
}

export interface AddDatabaseColumnRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  name: string;
  type: ColumnType;
  options?: string[];
  /** Option name -> color for `options` (select only); unnamed ones are `default`. */
  optionColors?: Record<string, string>;
  /** Index of the new column (0 = first); omitted appends it. */
  position?: number;
}

export interface UpdateDatabaseViewRequest {
  databaseId: string;
  expectedViewVersion: number;
  hiddenColumnIds: string[];
  sort: DatabaseSortDto | null;
  columnWidths: Record<string, number>;
}

/** Renames a row without touching its content. */
export interface RenameDatabaseRowRequest {
  noteId: string;
  title: string;
  expectedVersion: number;
}

export interface RenameDatabaseColumnRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
  name: string;
}

export interface ChangeDatabaseColumnTypeRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
  type: ColumnType;
  options?: string[];
  /**
   * Option name -> color for `options`; an option it does not name keeps the
   * color it had under the same name (`default` when new).
   */
  optionColors?: Record<string, string>;
}

export interface UpdateDatabaseColumnOptionsRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
  options: string[];
  /**
   * Option name -> color. An option it does not name keeps its current color
   * (`default` when new); omit it to send names only.
   */
  optionColors?: Record<string, string>;
}

/** Renames one select option; rows holding the old name get the new one. */
export interface RenameDatabaseSelectOptionRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
  name: string;
  newName: string;
}

export interface DeleteDatabaseColumnRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
}

export interface ReorderDatabaseColumnsRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnIds: string[];
}

export interface RenameDatabaseRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  name: string;
}
