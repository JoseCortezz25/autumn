/** Wire contracts mirroring `src-tauri/src/features/databases/dto.rs` (camelCase). */

import type { NoteDto } from '@/features/notes/api/note.contracts';
import type { ColumnType } from '../model/column-value';

export interface ColumnDto {
  id: string;
  name: string;
  /** Wire string; one of `ColumnType`. */
  type: string;
  /** Present only for `select` columns. */
  options?: string[];
}

export interface DatabaseDto {
  id: string;
  hostNoteId: string;
  name: string;
  columns: ColumnDto[];
  /** Pass back as `expectedSchemaVersion` on every schema change. */
  schemaVersion: number;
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
}

export interface CreateDatabaseRequest {
  hostNoteId: string;
  name: string;
  columns: NewColumnRequest[];
}

export interface CreateDatabaseRowRequest {
  databaseId: string;
  title?: string;
}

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
}

export interface UpdateDatabaseColumnOptionsRequest {
  databaseId: string;
  expectedSchemaVersion: number;
  columnId: string;
  options: string[];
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
