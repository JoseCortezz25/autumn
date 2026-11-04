import { useState } from 'react';
import {
  addDatabaseColumn,
  changeDatabaseColumnType,
  createDatabaseRow,
  deleteDatabase,
  deleteDatabaseColumn,
  moveRowToDatabase,
  renameDatabase,
  renameDatabaseColumn,
  reorderDatabaseColumns,
  unlinkRow,
  updateDatabaseColumnOptions,
  updateRowProperties
} from '../api/database-client';
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto
} from '../api/database.contracts';
import type { ColumnType } from '../model/column-value';
import { moveColumnIds } from '../model/column-order';
import { databaseMessages } from '../messages';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { getSharedErrorMessage } from '@/shared/i18n/messages';
import { requestNotesReload } from '@/features/notes/hooks/use-notes-changed';

export type CellValue = string | number | boolean | null;

export interface DatabaseActions {
  notice: string | null;
  dismissNotice: () => void;
  reportNotice: (message: string) => void;
  setCell: (
    row: DatabaseRowDto,
    column: ColumnDto,
    value: CellValue
  ) => Promise<boolean>;
  addRow: (databaseId: string) => Promise<boolean>;
  unlinkRow: (row: DatabaseRowDto) => Promise<boolean>;
  moveRow: (row: DatabaseRowDto, targetDatabaseId: string) => Promise<boolean>;
  addColumn: (
    database: DatabaseDto,
    name: string,
    type: ColumnType,
    options?: string[]
  ) => Promise<boolean>;
  renameColumn: (
    database: DatabaseDto,
    column: ColumnDto,
    name: string
  ) => Promise<boolean>;
  changeColumnType: (
    database: DatabaseDto,
    column: ColumnDto,
    type: ColumnType,
    options?: string[]
  ) => Promise<boolean>;
  updateOptions: (
    database: DatabaseDto,
    column: ColumnDto,
    options: string[]
  ) => Promise<boolean>;
  deleteColumn: (database: DatabaseDto, column: ColumnDto) => Promise<boolean>;
  moveColumn: (
    database: DatabaseDto,
    column: ColumnDto,
    direction: -1 | 1
  ) => Promise<boolean>;
  renameDatabase: (database: DatabaseDto, name: string) => Promise<boolean>;
  deleteDatabase: (database: DatabaseDto) => Promise<boolean>;
}

/**
 * Every mutation goes through here: on success the database is refetched; on
 * a conflict the copy is refetched and the user is told why; nothing is
 * overwritten silently.
 */
export function useDatabaseActions(refetch: () => void): DatabaseActions {
  const [notice, setNotice] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      setNotice(null);
      refetch();
      requestNotesReload();
      return true;
    } catch (error: unknown) {
      const appError = toAppError(error);
      if (appError.code === ERROR_CODES.conflict) {
        setNotice(databaseMessages.conflict);
        refetch();
      } else {
        setNotice(getSharedErrorMessage(appError.code));
      }
      return false;
    }
  }

  function schemaAction(action: () => Promise<unknown>) {
    return run(action);
  }

  return {
    notice,
    dismissNotice: () => setNotice(null),
    reportNotice: message => setNotice(message),
    setCell: (row, column, value) =>
      run(() =>
        updateRowProperties({
          noteId: row.id,
          properties: { [column.id]: value },
          expectedVersion: row.version
        })
      ),
    addRow: databaseId =>
      run(() =>
        createDatabaseRow({ databaseId, title: databaseMessages.newRow })
      ),
    unlinkRow: row =>
      run(() => unlinkRow({ noteId: row.id, expectedVersion: row.version })),
    moveRow: (row, targetDatabaseId) =>
      run(() =>
        moveRowToDatabase({
          noteId: row.id,
          targetDatabaseId,
          expectedVersion: row.version
        })
      ),
    addColumn: (database, name, type, options) =>
      schemaAction(() =>
        addDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          name,
          type,
          options
        })
      ),
    renameColumn: (database, column, name) =>
      schemaAction(() =>
        renameDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          columnId: column.id,
          name
        })
      ),
    changeColumnType: (database, column, type, options) =>
      schemaAction(() =>
        changeDatabaseColumnType({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          columnId: column.id,
          type,
          options
        })
      ),
    updateOptions: (database, column, options) =>
      schemaAction(() =>
        updateDatabaseColumnOptions({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          columnId: column.id,
          options
        })
      ),
    deleteColumn: (database, column) =>
      schemaAction(() =>
        deleteDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          columnId: column.id
        })
      ),
    moveColumn: (database, column, direction) => {
      const next = moveColumnIds(
        database.columns.map(item => item.id),
        column.id,
        direction
      );
      if (!next) {
        return Promise.resolve(false);
      }
      return schemaAction(() =>
        reorderDatabaseColumns({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          columnIds: next
        })
      );
    },
    renameDatabase: (database, name) =>
      schemaAction(() =>
        renameDatabase({
          databaseId: database.id,
          expectedSchemaVersion: database.schemaVersion,
          name
        })
      ),
    deleteDatabase: database => run(() => deleteDatabase(database.id))
  };
}
