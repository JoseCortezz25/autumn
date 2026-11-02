import { createDatabase } from './database-client';
import { databaseMessages } from '../messages';
import { COLUMN_TYPES } from '../model/column-value';

/** Creates a database hosted by `hostNoteId` with the default columns. */
export async function createDefaultDatabase(
  hostNoteId: string
): Promise<string> {
  const database = await createDatabase({
    hostNoteId,
    name: databaseMessages.defaultName,
    columns: [
      { name: databaseMessages.defaultColumns.name, type: COLUMN_TYPES.text },
      {
        name: databaseMessages.defaultColumns.status,
        type: COLUMN_TYPES.select,
        options: [...databaseMessages.defaultColumns.statusOptions]
      }
    ]
  });
  return database.id;
}
