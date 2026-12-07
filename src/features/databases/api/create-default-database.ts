import { createDatabase } from './database-client';
import { databaseMessages } from '../messages';
import { COLUMN_TYPES } from '../model/column-value';
import { rotatingOptionColors } from '../model/select-options';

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
        options: [...databaseMessages.defaultColumns.statusOptions],
        optionColors: rotatingOptionColors(
          databaseMessages.defaultColumns.statusOptions
        )
      }
    ]
  });
  return database.id;
}
