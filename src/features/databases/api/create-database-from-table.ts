import { createDatabaseFromTable as requestDatabaseFromTable } from './database-client';
import { databaseMessages } from '../messages';

/** A Markdown table read as a database: the first cell of a row is its title. */
export interface TableDatabaseSource {
  /** Text column names, in order; the title column is not one of them. */
  columns: string[];
  /** Each row's title and its values in column order. */
  rows: Array<{ title: string; values: string[] }>;
}

/**
 * Creates a database hosted by `hostNoteId` from a table: one text column per
 * name and one row per table row, all in one transaction. Returns its id.
 */
export async function createDatabaseFromTable(
  hostNoteId: string,
  source: TableDatabaseSource
): Promise<string> {
  const database = await requestDatabaseFromTable({
    hostNoteId,
    name: databaseMessages.defaultName,
    columns: [...source.columns],
    // Only the wire fields: the command rejects unknown fields.
    rows: source.rows.map(row => ({
      title: row.title,
      values: [...row.values]
    }))
  });
  return database.id;
}
