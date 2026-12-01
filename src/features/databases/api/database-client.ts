import { ipcInvoke } from '@/shared/ipc/client';
import type { NoteDto } from '@/features/notes/api/note.contracts';
import type {
  AddDatabaseColumnRequest,
  ChangeDatabaseColumnTypeRequest,
  CreateDatabaseFromTableRequest,
  CreateDatabaseRequest,
  CreateDatabaseRowRequest,
  DatabaseDto,
  DatabaseRowsDto,
  DatabaseSummaryDto,
  DeleteDatabaseColumnRequest,
  MoveRowToDatabaseRequest,
  RenameDatabaseColumnRequest,
  RenameDatabaseRequest,
  RenameDatabaseRowRequest,
  RenameDatabaseSelectOptionRequest,
  ReorderDatabaseColumnsRequest,
  UnlinkRowRequest,
  UpdateDatabaseColumnOptionsRequest,
  UpdateDatabaseViewRequest,
  UpdateRowPropertiesRequest
} from './database.contracts';

export function createDatabase(
  request: CreateDatabaseRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('create_database', { request });
}

/** Creates the database, its columns and its rows in one transaction. */
export function createDatabaseFromTable(
  request: CreateDatabaseFromTableRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('create_database_from_table', { request });
}

export function listDatabases(): Promise<DatabaseSummaryDto[]> {
  return ipcInvoke<DatabaseSummaryDto[]>('list_databases');
}

export function getDatabase(databaseId: string): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('get_database', { request: { databaseId } });
}

export function listDatabaseRows(databaseId: string): Promise<DatabaseRowsDto> {
  return ipcInvoke<DatabaseRowsDto>('list_database_rows', {
    request: { databaseId }
  });
}

export function deleteDatabase(databaseId: string): Promise<void> {
  return ipcInvoke<void>('delete_database', { request: { databaseId } });
}

export function createDatabaseRow(
  request: CreateDatabaseRowRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('create_database_row', { request });
}

export function updateRowProperties(
  request: UpdateRowPropertiesRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('update_row_properties', { request });
}

export function moveRowToDatabase(
  request: MoveRowToDatabaseRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('move_row_to_database', { request });
}

export function unlinkRow(request: UnlinkRowRequest): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('unlink_row', { request });
}

export function addDatabaseColumn(
  request: AddDatabaseColumnRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('add_database_column', { request });
}

export function renameDatabaseColumn(
  request: RenameDatabaseColumnRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('rename_database_column', { request });
}

export function changeDatabaseColumnType(
  request: ChangeDatabaseColumnTypeRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('change_database_column_type', { request });
}

export function updateDatabaseColumnOptions(
  request: UpdateDatabaseColumnOptionsRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('update_database_column_options', { request });
}

export function renameDatabaseSelectOption(
  request: RenameDatabaseSelectOptionRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('rename_database_select_option', { request });
}

export function deleteDatabaseColumn(
  request: DeleteDatabaseColumnRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('delete_database_column', { request });
}

export function reorderDatabaseColumns(
  request: ReorderDatabaseColumnsRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('reorder_database_columns', { request });
}

export function renameDatabase(
  request: RenameDatabaseRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('rename_database', { request });
}

export function updateDatabaseView(
  request: UpdateDatabaseViewRequest
): Promise<DatabaseDto> {
  return ipcInvoke<DatabaseDto>('update_database_view', { request });
}

export function renameDatabaseRow(
  request: RenameDatabaseRowRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('rename_database_row', { request });
}
