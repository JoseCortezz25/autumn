import { z } from 'zod';
import type {
  DatabaseRepository,
  DatabaseSummary
} from '../features/databases/database-repository';
import type { Database } from '../features/databases/database-domain';
import { SELECT_OPTION_COLORS } from '../features/databases/database-domain';
import type { NoteRepository } from '../features/notes/note-repository';
import type { DatabaseRow } from '../features/databases/database-service';
import {
  addDatabaseColumn,
  changeDatabaseColumnType,
  createDatabase,
  createDatabaseRow,
  deleteDatabase,
  deleteDatabaseColumn,
  getDatabase,
  listDatabaseRows,
  listDatabases,
  moveRowToDatabase,
  renameDatabase,
  renameDatabaseColumn,
  renameDatabaseSelectOption,
  reorderDatabaseColumns,
  reorderDatabaseRow,
  unlinkRow,
  updateDatabaseColumnOptions,
  updateRowProperties
} from '../features/databases/database-service';
import {
  MAX_COLUMN_NAME_CHARS,
  MAX_COLUMNS,
  MAX_DATABASE_NAME_CHARS,
  MAX_DATABASES_PER_HOST,
  MAX_SELECT_OPTION_CHARS,
  MAX_SELECT_OPTIONS,
  MAX_TEXT_PROPERTY_CHARS
} from '../shared/contract';
import { noteToDto } from './note-tools';
import {
  ADDITIVE_WRITE,
  DESTRUCTIVE_DELETE,
  IDEMPOTENT_WRITE,
  OVERWRITING_WRITE,
  READ_ONLY
} from './tool-annotations';
import { defineTool } from './tool-definition';
import type { ToolDefinition } from './tool-definition';

/** Repositories the database tools use; both share one SQLite connection. */
export interface DatabaseToolContext {
  notes: NoteRepository;
  databases: DatabaseRepository;
}

const DATABASE_OVERVIEW =
  'A database is a table stored inside a note (its host). Every row is a child page of the host ' +
  'with its own title and Markdown content, plus typed property values keyed by column id. ' +
  'Column types: text, number, select, checkbox, date, url, email, phone, created_time, ' +
  'last_edited_time. created_time and last_edited_time are read-only: their value is the ' +
  "row's `createdAt` / `updatedAt`. Pass `databaseId` from create_database or get_database. " +
  'Timestamps are Unix epoch milliseconds.';

const VIEW_NOTE =
  'The result includes `view` (the app table view: `hiddenColumnIds` and `sort`, read-only here) ' +
  'and `viewVersion`.';

const SCHEMA_VERSION_NOTE =
  'Schema changes are guarded: pass `expectedSchemaVersion` (the `schemaVersion` you last read). ' +
  'A stale value fails with `conflict` and nothing changes. Each successful change bumps ' +
  '`schemaVersion` by 1. Changes never delete row values.';

const VERSION_NOTE =
  'Pass `expectedVersion` (the `version` you last read). A mismatch fails with `conflict`. ' +
  'On success `version` increases by 1.';

const databaseIdField = z
  .string()
  .describe('Database id (UUID) from create_database or get_database.');

const noteIdField = z
  .string()
  .describe('Row or page id (UUID) from list_database_rows or get_note.');

const columnIdField = z
  .string()
  .describe('Column id (UUID) from get_database.');

const schemaVersionField = z
  .number()
  .int()
  .describe('The `schemaVersion` you last read for this database.');

const columnTypeField = z
  .string()
  .describe(
    'Column type: text, number, select, checkbox, date, url, email, phone, created_time or last_edited_time.'
  );

const optionsField = z
  .array(z.string())
  .nullable()
  .optional()
  .describe(
    `Only for select columns: the option labels (at most ${MAX_SELECT_OPTIONS}, each 1-${MAX_SELECT_OPTION_CHARS} characters, unique). Omit for other types.`
  );

const columnNameField = z
  .string()
  .describe(`Column name (1-${MAX_COLUMN_NAME_CHARS} characters).`);

function databaseToDto(database: Database): Record<string, unknown> {
  return {
    id: database.id,
    hostNoteId: database.hostNoteId,
    name: database.name,
    columns: database.columns.map(column => ({
      id: column.id,
      name: column.name,
      type: column.type,
      ...(column.type === 'select'
        ? { options: column.options, optionColors: column.optionColors }
        : {})
    })),
    schemaVersion: database.schemaVersion,
    view: {
      hiddenColumnIds: database.view.hiddenColumnIds,
      sort: database.view.sort
    },
    viewVersion: database.viewVersion,
    createdAt: database.createdAt,
    updatedAt: database.updatedAt
  };
}

function summaryToDto(summary: DatabaseSummary): Record<string, unknown> {
  return {
    id: summary.id,
    name: summary.name,
    hostNoteId: summary.hostNoteId,
    hostTitle: summary.hostTitle,
    schemaVersion: summary.schemaVersion,
    columnCount: summary.columnCount
  };
}

function rowToDto(row: DatabaseRow): Record<string, unknown> {
  return {
    ...noteToDto(row.note),
    invalidColumnIds: row.invalidColumnIds
  };
}

function nullableOptions(
  options: string[] | null | undefined
): string[] | undefined {
  return options ?? undefined;
}

const columnDefinitionField = z.object({
  name: columnNameField,
  type: columnTypeField,
  options: optionsField
});

/** Every database tool, in the order the server registers them. */
export const DATABASE_TOOLS: ReadonlyArray<
  ToolDefinition<DatabaseToolContext>
> = [
  defineTool({
    name: 'create_database',
    title: 'Create database',
    description:
      `${DATABASE_OVERVIEW} Creates a database hosted by \`hostNoteId\` (at most ${MAX_DATABASES_PER_HOST} ` +
      `per note). \`name\`: 1-${MAX_DATABASE_NAME_CHARS} characters. \`columns\` is optional and ` +
      `lists at most ${MAX_COLUMNS} columns in order. Returns the database with its column ids.`,
    inputSchema: {
      hostNoteId: z
        .string()
        .describe('Note that will host the database (UUID).'),
      name: z
        .string()
        .describe(`Database name (1-${MAX_DATABASE_NAME_CHARS} characters).`),
      columns: z
        .array(columnDefinitionField)
        .optional()
        .describe('Initial columns, in order. Omit for none.')
    },
    annotations: ADDITIVE_WRITE,
    run: (context: DatabaseToolContext, { hostNoteId, name, columns }) => ({
      database: databaseToDto(
        createDatabase(
          context.databases,
          hostNoteId,
          name,
          (columns ?? []).map(column => ({
            name: column.name,
            type: column.type,
            options: nullableOptions(column.options)
          }))
        )
      )
    })
  }),

  defineTool({
    name: 'list_databases',
    title: 'List databases',
    description:
      'List every database in the workspace, ordered by name, across all host notes. Each entry ' +
      'has `id`, `name`, `hostNoteId`, `hostTitle`, `schemaVersion` and `columnCount` (no columns; ' +
      'use get_database for the schema). Use it to find move targets for move_row_to_database.',
    inputSchema: {},
    annotations: READ_ONLY,
    run: (context: DatabaseToolContext) => ({
      databases: listDatabases(context.databases).map(summaryToDto)
    })
  }),

  defineTool({
    name: 'get_database',
    title: 'Get database',
    description:
      `${DATABASE_OVERVIEW} Returns the database schema (columns in order) and its ` +
      '`schemaVersion`. Select columns list `options` (names, in order) and `optionColors` ' +
      '(the color of every option, by name). Use `schemaVersion` as `expectedSchemaVersion` for schema changes. ' +
      VIEW_NOTE,
    inputSchema: { databaseId: databaseIdField },
    annotations: READ_ONLY,
    run: (context: DatabaseToolContext, { databaseId }) => ({
      database: databaseToDto(getDatabase(context.databases, databaseId))
    })
  }),

  defineTool({
    name: 'list_database_rows',
    title: 'List database rows',
    description:
      `${DATABASE_OVERVIEW} Returns the database schema and every row in its manual order ` +
      '(the order the app shows when its view has no sort; new rows go last; see ' +
      'reorder_database_row). ' +
      'Each row is a note with `properties` keyed by column id and `invalidColumnIds`: columns ' +
      'whose stored value does not match the current column type or options. Invalid values are ' +
      'kept in `properties` and show as empty cells; they become valid again when they fit. ' +
      VIEW_NOTE,
    inputSchema: { databaseId: databaseIdField },
    annotations: READ_ONLY,
    run: (context: DatabaseToolContext, { databaseId }) => {
      const snapshot = listDatabaseRows(context.databases, databaseId);
      return {
        database: databaseToDto(snapshot.database),
        rows: snapshot.rows.map(rowToDto)
      };
    }
  }),

  defineTool({
    name: 'create_database_row',
    title: 'Create database row',
    description:
      `${DATABASE_OVERVIEW} Adds an empty row (a child page of the database host) with version 1. ` +
      '`title` is optional and defaults to "Untitled". Set values afterwards with update_row_properties.',
    inputSchema: {
      databaseId: databaseIdField,
      title: z.string().optional().describe('Row title.')
    },
    annotations: ADDITIVE_WRITE,
    run: (context: DatabaseToolContext, { databaseId, title }) => ({
      note: noteToDto(createDatabaseRow(context.databases, databaseId, title))
    })
  }),

  defineTool({
    name: 'update_row_properties',
    title: 'Update row properties',
    description:
      `${DATABASE_OVERVIEW} Sets property values of a row. \`properties\` maps column ids to values: ` +
      'text is a string (at most ' +
      `${MAX_TEXT_PROPERTY_CHARS} characters), number a finite number, checkbox a boolean, select one ` +
      'of the column options, date a YYYY-MM-DD calendar date, url an absolute http(s) URL, email ' +
      'like name@example.com, phone digits with + - ( ) . and spaces (url, email and phone are ' +
      `strings of at most ${MAX_TEXT_PROPERTY_CHARS} characters). A \`null\` value clears that column. ` +
      'created_time and last_edited_time columns are read-only (`validation_failed`). ' +
      "Keys that are not columns of the row's database are rejected. Other stored values are kept. " +
      VERSION_NOTE,
    inputSchema: {
      noteId: noteIdField,
      expectedVersion: z
        .number()
        .int()
        .describe('The row `version` you last read.'),
      properties: z
        .record(z.string(), z.unknown())
        .describe('Patch: column id to value, or null to clear it.')
    },
    annotations: OVERWRITING_WRITE,
    run: (
      context: DatabaseToolContext,
      { noteId, expectedVersion, properties }
    ) => ({
      note: noteToDto(
        updateRowProperties(
          context.notes,
          context.databases,
          noteId,
          properties,
          expectedVersion
        )
      )
    })
  }),

  defineTool({
    name: 'move_row_to_database',
    title: 'Move row to database',
    description:
      `${DATABASE_OVERVIEW} Moves a row into another database. The row keeps its property values; ` +
      'it becomes a child of the target host. Its ordinary child pages (not rows) move back to the ' +
      "row's previous parent. A row cannot move into itself or one of its descendants. " +
      VERSION_NOTE,
    inputSchema: {
      noteId: noteIdField,
      targetDatabaseId: z
        .string()
        .describe('Database to move the row into (UUID).'),
      expectedVersion: z
        .number()
        .int()
        .describe('The row `version` you last read.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { noteId, targetDatabaseId, expectedVersion }
    ) => ({
      note: noteToDto(
        moveRowToDatabase(
          context.databases,
          noteId,
          targetDatabaseId,
          expectedVersion
        )
      )
    })
  }),

  defineTool({
    name: 'unlink_row',
    title: 'Unlink row',
    description:
      `${DATABASE_OVERVIEW} Turns a row into an ordinary page under the same host. Its property ` +
      "values are kept. Its ordinary child pages move back to the row's previous parent. " +
      VERSION_NOTE,
    inputSchema: {
      noteId: noteIdField,
      expectedVersion: z
        .number()
        .int()
        .describe('The row `version` you last read.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (context: DatabaseToolContext, { noteId, expectedVersion }) => ({
      note: noteToDto(unlinkRow(context.databases, noteId, expectedVersion))
    })
  }),

  defineTool({
    name: 'reorder_database_row',
    title: 'Reorder database row',
    description:
      `${DATABASE_OVERVIEW} Moves a row before or after another row of the same database in its ` +
      'manual order (the order list_database_rows returns). Pass `expectedVersion` (the row ' +
      '`version` you last read): a mismatch, or a row that is no longer in the database, fails ' +
      'with `conflict`. Reordering is not an edit: `version` and `updatedAt` do not change.',
    inputSchema: {
      databaseId: databaseIdField,
      noteId: noteIdField,
      expectedVersion: z
        .number()
        .int()
        .describe('The row `version` you last read.'),
      anchorNoteId: z
        .string()
        .describe('Another row of the same database to place the row next to.'),
      placement: z
        .enum(['before', 'after'])
        .describe('`before` or `after` the anchor row.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, noteId, expectedVersion, anchorNoteId, placement }
    ) => ({
      note: noteToDto(
        reorderDatabaseRow(
          context.databases,
          databaseId,
          noteId,
          expectedVersion,
          anchorNoteId,
          placement
        )
      )
    })
  }),

  defineTool({
    name: 'delete_database',

    title: 'Delete database',
    description:
      'Permanently delete a database and its schema. Its rows are NOT deleted: they become ordinary ' +
      'pages under the host and keep their property values. This cannot be undone; confirm with the ' +
      'user unless they explicitly asked for it.',
    inputSchema: { databaseId: databaseIdField },
    annotations: DESTRUCTIVE_DELETE,
    run: (context: DatabaseToolContext, { databaseId }) => {
      deleteDatabase(context.databases, databaseId);
      return { deleted: true, id: databaseId };
    }
  }),

  defineTool({
    name: 'add_database_column',
    title: 'Add database column',
    description:
      `${DATABASE_OVERVIEW} Adds a column (at most ${MAX_COLUMNS} per database), last or at ` +
      `\`position\`. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      name: columnNameField,
      type: columnTypeField,
      options: optionsField,
      position: z
        .number()
        .int()
        .nullable()
        .optional()
        .describe(
          'Index of the new column (0 = first, at most the current column count). Omit to append it.'
        )
    },
    annotations: ADDITIVE_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, name, type, options, position }
    ) => ({
      database: databaseToDto(
        addDatabaseColumn(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          name,
          type,
          options,
          position
        )
      )
    })
  }),

  defineTool({
    name: 'rename_database_column',
    title: 'Rename database column',
    description: `${DATABASE_OVERVIEW} Renames a column. Its id and values are unchanged. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnId: columnIdField,
      name: columnNameField
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnId, name }
    ) => ({
      database: databaseToDto(
        renameDatabaseColumn(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnId,
          name
        )
      )
    })
  }),

  defineTool({
    name: 'change_database_column_type',
    title: 'Change database column type',
    description:
      `${DATABASE_OVERVIEW} Changes a column to any type. Existing values that do not fit the new ` +
      'type are kept raw and reported as `invalidColumnIds` on their rows. Pass `options` when the new ' +
      `type is select. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnId: columnIdField,
      type: columnTypeField,
      options: optionsField
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnId, type, options }
    ) => ({
      database: databaseToDto(
        changeDatabaseColumnType(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnId,
          type,
          options
        )
      )
    })
  }),

  defineTool({
    name: 'update_database_column_options',
    title: 'Update select column options',
    description:
      `${DATABASE_OVERVIEW} Replaces the option list of a select column. Removing an option never ` +
      'deletes stored values; rows that use it report the column in `invalidColumnIds`. Every ' +
      'option has a color (get_database returns them as `optionColors`); pass `optionColors` to ' +
      'set some, and the others keep theirs. To rename an option use rename_database_select_option. ' +
      SCHEMA_VERSION_NOTE,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnId: columnIdField,
      options: z
        .array(z.string())
        .describe('The complete new option list (unique, non-empty).'),
      optionColors: z
        .record(z.string(), z.string())
        .nullable()
        .optional()
        .describe(
          `Optional option name -> color (${SELECT_OPTION_COLORS.join(', ')}). Every key must be in ` +
            '`options`. An option not named here keeps its current color (`default` when new).'
        )
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnId, options, optionColors }
    ) => ({
      database: databaseToDto(
        updateDatabaseColumnOptions(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnId,
          options,
          optionColors
        )
      )
    })
  }),

  defineTool({
    name: 'rename_database_select_option',
    title: 'Rename select option',
    description:
      `${DATABASE_OVERVIEW} Renames one option of a select column, keeping its color and ` +
      'position, and in the same write gives every row whose value was the old name the new ' +
      'name (each such row gets a new `version`). Prefer this over update_database_column_options ' +
      `to rename, which would leave those rows on the old name. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnId: columnIdField,
      name: z.string().describe('Current option name.'),
      newName: z
        .string()
        .describe(
          `New option name (1-${MAX_SELECT_OPTION_CHARS} characters, not another option's name).`
        )
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnId, name, newName }
    ) => ({
      database: databaseToDto(
        renameDatabaseSelectOption(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnId,
          name,
          newName
        )
      )
    })
  }),

  defineTool({
    name: 'delete_database_column',
    title: 'Delete database column',
    description:
      `${DATABASE_OVERVIEW} Removes a column from the schema. Its values stay stored in the rows ` +
      'and reappear if the column is restored with the same id. This cannot be undone from this ' +
      `server; confirm with the user unless they explicitly asked for it. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnId: columnIdField
    },
    annotations: DESTRUCTIVE_DELETE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnId }
    ) => ({
      database: databaseToDto(
        deleteDatabaseColumn(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnId
        )
      )
    })
  }),

  defineTool({
    name: 'reorder_database_columns',
    title: 'Reorder database columns',
    description:
      `${DATABASE_OVERVIEW} Sets the column order. \`columnIds\` must list every column of the ` +
      `database exactly once, in the new order. ${SCHEMA_VERSION_NOTE}`,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      columnIds: z
        .array(z.string())
        .describe('Every column id, in the new order.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, columnIds }
    ) => ({
      database: databaseToDto(
        reorderDatabaseColumns(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          columnIds
        )
      )
    })
  }),

  defineTool({
    name: 'rename_database',
    title: 'Rename database',
    description:
      `${DATABASE_OVERVIEW} Renames the database (1-${MAX_DATABASE_NAME_CHARS} characters). ` +
      SCHEMA_VERSION_NOTE,
    inputSchema: {
      databaseId: databaseIdField,
      expectedSchemaVersion: schemaVersionField,
      name: z
        .string()
        .describe(
          `New database name (1-${MAX_DATABASE_NAME_CHARS} characters).`
        )
    },
    annotations: IDEMPOTENT_WRITE,
    run: (
      context: DatabaseToolContext,
      { databaseId, expectedSchemaVersion, name }
    ) => ({
      database: databaseToDto(
        renameDatabase(
          context.databases,
          databaseId,
          expectedSchemaVersion,
          name
        )
      )
    })
  })
];
