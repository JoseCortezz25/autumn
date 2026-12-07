import { useRef, useState } from 'react';
import {
  addDatabaseColumn,
  changeDatabaseColumnType,
  createDatabaseRow,
  deleteDatabase,
  deleteDatabaseColumn,
  deleteDatabaseRows,
  duplicateDatabaseRows,
  moveRowToDatabase,
  renameDatabase,
  renameDatabaseColumn,
  renameDatabaseRow,
  renameDatabaseSelectOption,
  reorderDatabaseColumns,
  reorderDatabaseRow,
  unlinkRow,
  updateDatabaseColumnOptions,
  updateDatabaseView,
  updateRowProperties
} from '../api/database-client';
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto,
  DatabaseViewDto,
  RowAnchorRequest
} from '../api/database.contracts';
import { MAX_ROWS_PER_ACTION } from '../api/database.contracts';
import type { ColumnType } from '../model/column-value';
import type { OptionColor } from '../model/select-options';
import { rotatingOptionColors } from '../model/select-options';
import { newestDatabase } from '../model/database-view';
import { databaseMessages } from '../messages';
import type { NoteDto } from '@/features/notes/api/note.contracts';
import { pinNote, unpinNote } from '@/features/notes/api/note-client';
import { toAppError } from '@/shared/ipc/app-error';
import { ERROR_CODES } from '@/shared/ipc/contracts';
import { openExternalUrl } from '@/shared/ipc/external-link-client';
import { getSharedErrorMessage } from '@/shared/i18n/messages';
import { requestNotesReload } from '@/features/notes/hooks/use-notes-changed';

export type CellValue = string | number | boolean | null;

export interface NewColumnInput {
  name: string;
  type: ColumnType;
  options?: string[];
}

/** Computes the next view from the newest known one. */
export type ViewChange = (
  view: DatabaseViewDto,
  database: DatabaseDto
) => DatabaseViewDto;

export interface DatabaseActions {
  notice: string | null;
  dismissNotice: () => void;
  reportNotice: (message: string) => void;
  /** The newest copy of `database` known here (results arrive before refetches). */
  resolveDatabase: (database: DatabaseDto) => DatabaseDto;
  setCell: (
    row: DatabaseRowDto,
    column: ColumnDto,
    value: CellValue
  ) => Promise<boolean>;
  /**
   * Creates an untitled row, last or next to `anchor` (a row of the same
   * database); resolves to it, or `null` when it failed.
   */
  addRow: (
    databaseId: string,
    anchor?: RowAnchorRequest
  ) => Promise<NoteDto | null>;
  /** Moves a row next to another row of its database (manual order). */
  reorderRow: (
    databaseId: string,
    row: DatabaseRowDto,
    anchor: RowAnchorRequest
  ) => Promise<boolean>;
  /** Copies rows, each right below its source; resolves to the copies. */
  duplicateRows: (
    databaseId: string,
    rows: ReadonlyArray<DatabaseRowDto>
  ) => Promise<NoteDto[] | null>;
  /** Permanently deletes rows (the caller confirms first). */
  deleteRows: (
    databaseId: string,
    rows: ReadonlyArray<DatabaseRowDto>
  ) => Promise<boolean>;
  /** Unlinks rows one by one; a partial failure is noticed. */
  unlinkRows: (rows: ReadonlyArray<DatabaseRowDto>) => Promise<boolean>;
  /** Moves rows one by one; a partial failure is noticed. */
  moveRows: (
    rows: ReadonlyArray<DatabaseRowDto>,
    targetDatabaseId: string
  ) => Promise<boolean>;
  /** Pins or unpins the row's note (Notion's Favorites). */
  setFavorite: (row: DatabaseRowDto, isFavorite: boolean) => Promise<boolean>;
  /** Renames a row (title only; its content is never written). */
  renameRow: (row: DatabaseRowDto, title: string) => Promise<boolean>;
  unlinkRow: (row: DatabaseRowDto) => Promise<boolean>;
  moveRow: (row: DatabaseRowDto, targetDatabaseId: string) => Promise<boolean>;
  /** Adds a column (last, or at `position`); resolves to the updated database. */
  addColumn: (
    database: DatabaseDto,
    column: NewColumnInput,
    position?: number
  ) => Promise<DatabaseDto | null>;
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
  /**
   * Appends several options (a bulk paste), each with the next rotation color
   * after the options the column already has.
   */
  addOptions: (
    database: DatabaseDto,
    column: ColumnDto,
    names: ReadonlyArray<string>
  ) => Promise<boolean>;
  /** Adds an option (last, with `color`) to a select column. */
  createOption: (
    database: DatabaseDto,
    column: ColumnDto,
    name: string,
    color: OptionColor
  ) => Promise<boolean>;
  /** Renames an option; rows holding it follow (same write, in Rust). */
  renameOption: (
    database: DatabaseDto,
    column: ColumnDto,
    name: string,
    newName: string
  ) => Promise<boolean>;
  recolorOption: (
    database: DatabaseDto,
    column: ColumnDto,
    name: string,
    color: OptionColor
  ) => Promise<boolean>;
  /** Removes an option; rows keep their value (reported as not matching). */
  deleteOption: (
    database: DatabaseDto,
    column: ColumnDto,
    name: string
  ) => Promise<boolean>;
  deleteColumn: (database: DatabaseDto, column: ColumnDto) => Promise<boolean>;
  /** `columnIds` lists every column of the database in the new order. */
  reorderColumns: (
    database: DatabaseDto,
    columnIds: ReadonlyArray<string>
  ) => Promise<boolean>;
  /** Writes the table view computed by `change` from the newest view. */
  updateView: (database: DatabaseDto, change: ViewChange) => Promise<boolean>;
  renameDatabase: (database: DatabaseDto, name: string) => Promise<boolean>;
  deleteDatabase: (database: DatabaseDto) => Promise<boolean>;
  /** Opens an http(s) link in the system browser. */
  openLink: (href: string) => void;
}

/**
 * Every mutation goes through here, one at a time and in order: each request
 * is built when its turn comes, from the newest schema, view and row versions
 * this hook has seen, so quick successive edits (rename on blur, then a menu
 * action; hiding two columns) never conflict with each other. On success the
 * database is refetched; on a conflict the copy is refetched and the user is
 * told why; nothing is overwritten silently.
 */
export function useDatabaseActions(refetch: () => void): DatabaseActions {
  const [notice, setNotice] = useState<string | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const databasesRef = useRef(new Map<string, DatabaseDto>());
  const rowVersionsRef = useRef(new Map<string, number>());

  function resolveDatabase(database: DatabaseDto): DatabaseDto {
    return newestDatabase(database, databasesRef.current.get(database.id));
  }

  function rememberDatabase(database: DatabaseDto): DatabaseDto {
    databasesRef.current.set(database.id, database);
    return database;
  }

  function rememberRow(note: NoteDto): NoteDto {
    rowVersionsRef.current.set(note.id, note.version);
    return note;
  }

  function rowVersion(row: DatabaseRowDto): number {
    return Math.max(row.version, rowVersionsRef.current.get(row.id) ?? 0);
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queueRef.current.then(task, task);
    queueRef.current = next.catch(() => undefined);
    return next;
  }

  /** Resolves to the action's result, or `null` when it failed (noticed). */
  function run<T>(action: () => Promise<T>): Promise<T | null> {
    return enqueue(async () => {
      try {
        const result = await action();
        setNotice(null);
        refetch();
        requestNotesReload();
        return result;
      } catch (error: unknown) {
        const appError = toAppError(error);
        if (appError.code === ERROR_CODES.conflict) {
          setNotice(databaseMessages.conflict);
          refetch();
        } else {
          setNotice(getSharedErrorMessage(appError.code));
        }
        return null;
      }
    });
  }

  async function succeeded(action: () => Promise<unknown>): Promise<boolean> {
    return (await run(action)) !== null;
  }

  /**
   * Runs `action` on every row in order, as one queued task: a failure never
   * stops the others, the database is refetched once, and a partial failure
   * is noticed. Resolves to whether every row succeeded.
   */
  function runEach(
    rows: ReadonlyArray<DatabaseRowDto>,
    action: (row: DatabaseRowDto) => Promise<unknown>
  ): Promise<boolean> {
    return enqueue(async () => {
      let failed = 0;
      for (const row of rows) {
        try {
          await action(row);
        } catch {
          failed += 1;
        }
      }
      refetch();
      requestNotesReload();
      setNotice(
        failed === 0
          ? null
          : databaseMessages.selection.partialFailure(failed, rows.length)
      );
      return failed === 0;
    });
  }

  /** `MAX_ROWS_PER_ACTION`-sized slices of the row ids, for the bulk commands. */
  function idChunks(rows: ReadonlyArray<DatabaseRowDto>): string[][] {
    const chunks: string[][] = [];
    for (let start = 0; start < rows.length; start += MAX_ROWS_PER_ACTION) {
      chunks.push(
        rows.slice(start, start + MAX_ROWS_PER_ACTION).map(row => row.id)
      );
    }
    return chunks;
  }

  /** A schema change built from the newest known schema version. */
  function schemaAction(
    database: DatabaseDto,
    action: (expectedSchemaVersion: number) => Promise<DatabaseDto>
  ): Promise<DatabaseDto | null> {
    return run(async () =>
      rememberDatabase(await action(resolveDatabase(database).schemaVersion))
    );
  }

  async function schemaSucceeded(
    database: DatabaseDto,
    action: (expectedSchemaVersion: number) => Promise<DatabaseDto>
  ): Promise<boolean> {
    return (await schemaAction(database, action)) !== null;
  }

  /** `column` as the newest known schema has it. */
  function newestColumn(database: DatabaseDto, column: ColumnDto): ColumnDto {
    return (
      resolveDatabase(database).columns.find(
        candidate => candidate.id === column.id
      ) ?? column
    );
  }

  /** Option names of `column` in the newest known schema. */
  function optionNamesOf(database: DatabaseDto, column: ColumnDto): string[] {
    return [...(newestColumn(database, column).options ?? [])];
  }

  /**
   * Colors for the options a column gets on a type change: a rotation color
   * for every name that had none under the same name (the core keeps those).
   */
  function colorsForRetypedOptions(
    database: DatabaseDto,
    column: ColumnDto,
    options: ReadonlyArray<string>
  ): Record<string, OptionColor> {
    const known = newestColumn(database, column).optionColors ?? {};
    const colors = rotatingOptionColors(options);
    for (const name of Object.keys(colors)) {
      if (Object.prototype.hasOwnProperty.call(known, name)) {
        delete colors[name];
      }
    }
    return colors;
  }

  /** Replaces the options with `change(newest names)` (plus any colors). */
  function optionsSucceeded(
    database: DatabaseDto,
    column: ColumnDto,
    change: (names: string[]) => {
      options: string[];
      optionColors?: Record<string, string>;
    }
  ): Promise<boolean> {
    return schemaSucceeded(database, expectedSchemaVersion =>
      updateDatabaseColumnOptions({
        databaseId: database.id,
        expectedSchemaVersion,
        columnId: column.id,
        ...change(optionNamesOf(database, column))
      })
    );
  }

  return {
    notice,
    dismissNotice: () => setNotice(null),
    reportNotice: message => setNotice(message),
    resolveDatabase,
    setCell: (row, column, value) =>
      succeeded(async () =>
        rememberRow(
          await updateRowProperties({
            noteId: row.id,
            properties: { [column.id]: value },
            expectedVersion: rowVersion(row)
          })
        )
      ),
    addRow: (databaseId, anchor) =>
      run(async () =>
        rememberRow(await createDatabaseRow({ databaseId, anchor }))
      ),
    reorderRow: (databaseId, row, anchor) =>
      succeeded(async () =>
        rememberRow(
          await reorderDatabaseRow({
            databaseId,
            noteId: row.id,
            expectedVersion: rowVersion(row),
            anchor
          })
        )
      ),
    duplicateRows: (databaseId, rows) =>
      run(async () => {
        const copies: NoteDto[] = [];
        for (const noteIds of idChunks(rows)) {
          copies.push(
            ...(await duplicateDatabaseRows({ databaseId, noteIds }))
          );
        }
        return copies.map(rememberRow);
      }),
    deleteRows: (databaseId, rows) =>
      succeeded(async () => {
        for (const noteIds of idChunks(rows)) {
          await deleteDatabaseRows({ databaseId, noteIds });
        }
      }),
    unlinkRows: rows =>
      runEach(rows, row =>
        unlinkRow({ noteId: row.id, expectedVersion: rowVersion(row) })
      ),
    moveRows: (rows, targetDatabaseId) =>
      runEach(rows, row =>
        moveRowToDatabase({
          noteId: row.id,
          targetDatabaseId,
          expectedVersion: rowVersion(row)
        })
      ),
    setFavorite: (row, isFavorite) =>
      succeeded(() => (isFavorite ? pinNote(row.id) : unpinNote(row.id))),

    renameRow: (row, title) =>
      succeeded(async () =>
        rememberRow(
          await renameDatabaseRow({
            noteId: row.id,
            title,
            expectedVersion: rowVersion(row)
          })
        )
      ),
    unlinkRow: row =>
      succeeded(() =>
        unlinkRow({ noteId: row.id, expectedVersion: rowVersion(row) })
      ),
    moveRow: (row, targetDatabaseId) =>
      succeeded(() =>
        moveRowToDatabase({
          noteId: row.id,
          targetDatabaseId,
          expectedVersion: rowVersion(row)
        })
      ),
    addColumn: (database, column, position) =>
      schemaAction(database, expectedSchemaVersion =>
        addDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion,
          name: column.name,
          type: column.type,
          options: column.options,
          optionColors:
            column.options === undefined
              ? undefined
              : rotatingOptionColors(column.options),
          position
        })
      ),
    renameColumn: (database, column, name) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        renameDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion,
          columnId: column.id,
          name
        })
      ),
    changeColumnType: (database, column, type, options) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        changeDatabaseColumnType({
          databaseId: database.id,
          expectedSchemaVersion,
          columnId: column.id,
          type,
          options,
          optionColors:
            options === undefined
              ? undefined
              : colorsForRetypedOptions(database, column, options)
        })
      ),
    addOptions: (database, column, names) =>
      optionsSucceeded(database, column, current => ({
        options: [...current, ...names],
        optionColors: rotatingOptionColors(names, current.length)
      })),
    createOption: (database, column, name, color) =>
      optionsSucceeded(database, column, names => ({
        options: [...names, name],
        optionColors: { [name]: color }
      })),
    renameOption: (database, column, name, newName) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        renameDatabaseSelectOption({
          databaseId: database.id,
          expectedSchemaVersion,
          columnId: column.id,
          name,
          newName
        })
      ),
    recolorOption: (database, column, name, color) =>
      optionsSucceeded(database, column, names => ({
        options: names,
        optionColors: { [name]: color }
      })),
    deleteOption: (database, column, name) =>
      optionsSucceeded(database, column, names => ({
        options: names.filter(option => option !== name)
      })),
    deleteColumn: (database, column) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        deleteDatabaseColumn({
          databaseId: database.id,
          expectedSchemaVersion,
          columnId: column.id
        })
      ),
    reorderColumns: (database, columnIds) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        reorderDatabaseColumns({
          databaseId: database.id,
          expectedSchemaVersion,
          columnIds: [...columnIds]
        })
      ),
    updateView: (database, change) =>
      succeeded(async () => {
        const current = resolveDatabase(database);
        const view = change(current.view, current);
        return rememberDatabase(
          await updateDatabaseView({
            databaseId: database.id,
            expectedViewVersion: current.viewVersion,
            hiddenColumnIds: view.hiddenColumnIds,
            sort: view.sort,
            columnWidths: view.columnWidths
          })
        );
      }),
    renameDatabase: (database, name) =>
      schemaSucceeded(database, expectedSchemaVersion =>
        renameDatabase({
          databaseId: database.id,
          expectedSchemaVersion,
          name
        })
      ),
    deleteDatabase: database => succeeded(() => deleteDatabase(database.id)),
    openLink: href => {
      openExternalUrl(href).catch(() =>
        setNotice(databaseMessages.openLinkFailed)
      );
    }
  };
}
