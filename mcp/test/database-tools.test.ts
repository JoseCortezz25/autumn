import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { openDatabase } from '../src/db/connection';
import { createServer } from '../src/tools/create-server';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

interface NoteDto {
  id: string;
  title: string;
  version: number;
  parentId: string | null;
  databaseId: string | null;
  properties: Record<string, unknown>;
}

interface RowDto extends NoteDto {
  invalidColumnIds: string[];
}

interface ColumnDto {
  id: string;
  name: string;
  type: string;
  options?: string[];
  optionColors?: Record<string, string>;
}

interface DatabaseViewDto {
  hiddenColumnIds: string[];
  sort: { key: string; direction: string } | null;
}

interface DatabaseDto {
  id: string;
  hostNoteId: string;
  name: string;
  columns: ColumnDto[];
  schemaVersion: number;
  view: DatabaseViewDto;
  viewVersion: number;
  createdAt: number;
  updatedAt: number;
}

interface DatabaseSummaryDto {
  id: string;
  name: string;
  hostNoteId: string;
  hostTitle: string;
  schemaVersion: number;
  columnCount: number;
  rowCount: number;
  createdAt: number;
  updatedAt: number;
}

/** Every structured payload the tests read; each call sets only its own fields. */
interface Envelope {
  note: NoteDto;
  database: DatabaseDto;
  databases: DatabaseSummaryDto[];
  rows: RowDto[];
  deleted: boolean;
  error?: { code: string; message: string; retryable: boolean };
}

let temp: TempDatabase;
let database: Database;
let client: Client;

beforeEach(async () => {
  temp = createTempDatabase();
  database = openDatabase(temp.path);
  const server = createServer(database);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport)
  ]);
});

afterEach(async () => {
  await client.close();
  database.close();
  temp.cleanup();
});

async function call(
  name: string,
  args: Record<string, unknown> = {}
): Promise<CallToolResult> {
  return (await client.callTool({ name, arguments: args })) as CallToolResult;
}

function structured(result: CallToolResult): Envelope {
  return (result.structuredContent ?? {}) as unknown as Envelope;
}

function errorCode(result: CallToolResult): unknown {
  expect(result.isError).toBe(true);
  return structured(result).error?.code;
}

async function note(title: string, parentId?: string): Promise<NoteDto> {
  const result = await call('create_note', { title, parentId });
  expect(result.isError).toBeFalsy();
  return structured(result).note;
}

async function createDatabaseFor(
  hostNoteId: string,
  columns: Record<string, unknown>[] = []
): Promise<DatabaseDto> {
  const result = await call('create_database', {
    hostNoteId,
    name: 'Tasks',
    columns
  });
  expect(result.isError).toBeFalsy();
  return structured(result).database;
}

function columnId(database: DatabaseDto, name: string): string {
  const column = database.columns.find(candidate => candidate.name === name);
  if (column === undefined) {
    throw new Error(`The test database has no column ${name}.`);
  }
  return column.id;
}

async function row(databaseId: string, title = 'Row'): Promise<NoteDto> {
  const result = await call('create_database_row', { databaseId, title });
  expect(result.isError).toBeFalsy();
  return structured(result).note;
}

const STANDARD_COLUMNS = [
  { name: 'Status', type: 'select', options: ['Todo', 'Done'] },
  { name: 'Estimate', type: 'number' },
  { name: 'Done', type: 'checkbox' },
  { name: 'Due', type: 'date' },
  { name: 'Notes', type: 'text' }
];

describe('create_database and get_database', () => {
  test('creates a database with column ids and schemaVersion 1', async () => {
    const host = await note('Host');
    const created = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    expect(created.hostNoteId).toBe(host.id);
    expect(created.schemaVersion).toBe(1);
    expect(created.columns).toHaveLength(5);
    expect(created.columns[0]).toMatchObject({
      name: 'Status',
      type: 'select',
      options: ['Todo', 'Done']
    });
    expect(created.columns[1]).not.toHaveProperty('options');

    const fetched = structured(
      await call('get_database', { databaseId: created.id })
    );
    expect(fetched.database).toEqual(created);
  });

  test('rejects an unknown column type, options on a non-select column, and a missing host', async () => {
    const host = await note('Host');
    expect(
      errorCode(
        await call('create_database', {
          hostNoteId: host.id,
          name: 'Db',
          columns: [{ name: 'A', type: 'formula' }]
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('create_database', {
          hostNoteId: host.id,
          name: 'Db',
          columns: [{ name: 'A', type: 'text', options: ['x'] }]
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('create_database', {
          hostNoteId: crypto.randomUUID(),
          name: 'Db'
        })
      )
    ).toBe('not_found');
  });

  test('get_database reports not_found and rejects malformed ids', async () => {
    expect(
      errorCode(await call('get_database', { databaseId: crypto.randomUUID() }))
    ).toBe('not_found');
    expect(errorCode(await call('get_database', { databaseId: 'nope' }))).toBe(
      'validation_failed'
    );
  });

  test('enforces the twenty-databases-per-note limit', async () => {
    const host = await note('Host');
    for (let index = 0; index < 20; index += 1) {
      await createDatabaseFor(host.id);
    }
    expect(
      errorCode(
        await call('create_database', { hostNoteId: host.id, name: 'Extra' })
      )
    ).toBe('validation_failed');
  });
});

describe('rows and property values', () => {
  test('create_database_row makes a child page with version 1 and an Untitled default', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const created = structured(
      await call('create_database_row', { databaseId: db.id })
    );
    expect(created.note).toMatchObject({
      title: 'Untitled',
      version: 1,
      parentId: host.id,
      databaseId: db.id,
      properties: {}
    });
    expect(
      errorCode(
        await call('create_database_row', { databaseId: crypto.randomUUID() })
      )
    ).toBe('not_found');
  });

  test('update_row_properties sets, clears and validates values, and guards the version', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const task = await row(db.id);
    const status = columnId(db, 'Status');
    const estimate = columnId(db, 'Estimate');
    const due = columnId(db, 'Due');
    const notes = columnId(db, 'Notes');

    const updated = structured(
      await call('update_row_properties', {
        noteId: task.id,
        expectedVersion: 1,
        properties: { [status]: 'Done', [estimate]: 3.5, [due]: '2024-02-29' }
      })
    );
    expect(updated.note.version).toBe(2);
    expect(updated.note.properties).toEqual({
      [status]: 'Done',
      [estimate]: 3.5,
      [due]: '2024-02-29'
    });

    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: task.id,
          expectedVersion: 1,
          properties: { [notes]: 'x' }
        })
      )
    ).toBe('conflict');
    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: task.id,
          expectedVersion: 2,
          properties: { [status]: 'Other' }
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: task.id,
          expectedVersion: 2,
          properties: { [estimate]: '3' }
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: task.id,
          expectedVersion: 2,
          properties: { [due]: '2023-02-29' }
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: task.id,
          expectedVersion: 2,
          properties: { 'unknown-column': 'x' }
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('update_row_properties', {
          noteId: host.id,
          expectedVersion: 1,
          properties: {}
        })
      )
    ).toBe('validation_failed');

    const cleared = structured(
      await call('update_row_properties', {
        noteId: task.id,
        expectedVersion: 2,
        properties: { [status]: null }
      })
    );
    expect(cleared.note.properties).toEqual({
      [estimate]: 3.5,
      [due]: '2024-02-29'
    });
  });

  test('keeps values that no longer fit, reports them as invalidColumnIds, and restores them when they fit again', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const task = await row(db.id);
    const estimate = columnId(db, 'Estimate');
    await call('update_row_properties', {
      noteId: task.id,
      expectedVersion: 1,
      properties: { [estimate]: 8 }
    });

    const retyped = structured(
      await call('change_database_column_type', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        columnId: estimate,
        type: 'text'
      })
    );
    expect(retyped.database.schemaVersion).toBe(2);
    const listed = structured(
      await call('list_database_rows', { databaseId: db.id })
    );
    expect(listed.rows[0]!.invalidColumnIds).toEqual([estimate]);
    expect(listed.rows[0]!.properties[estimate]).toBe(8);

    await call('change_database_column_type', {
      databaseId: db.id,
      expectedSchemaVersion: 2,
      columnId: estimate,
      type: 'number'
    });
    const restored = structured(
      await call('list_database_rows', { databaseId: db.id })
    );
    expect(restored.rows[0]!.invalidColumnIds).toEqual([]);
  });
});

describe('manual row order', () => {
  async function titles(databaseId: string): Promise<string[]> {
    const result = await call('list_database_rows', { databaseId });
    expect(result.isError).toBeFalsy();
    return structured(result).rows.map(listed => listed.title);
  }

  test('new rows go last and list_database_rows follows the manual order', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id);
    await row(db.id, 'A');
    const b = await row(db.id, 'B');
    await row(db.id, 'C');
    // The app placed B first (a manual reorder stored in row_position).
    database.query('UPDATE notes SET row_position = -1 WHERE id = ?').run(b.id);
    await row(db.id, 'D');
    expect(await titles(db.id)).toEqual(['B', 'A', 'C', 'D']);
  });

  test('reorder_database_row moves a row without editing it', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id);
    const a = await row(db.id, 'A');
    await row(db.id, 'B');
    const c = await row(db.id, 'C');
    const moved = structured(
      await call('reorder_database_row', {
        databaseId: db.id,
        noteId: c.id,
        expectedVersion: c.version,
        anchorNoteId: a.id,
        placement: 'before'
      })
    ).note;
    expect(moved.version).toBe(c.version);
    expect(await titles(db.id)).toEqual(['C', 'A', 'B']);
    await call('reorder_database_row', {
      databaseId: db.id,
      noteId: a.id,
      expectedVersion: a.version,
      anchorNoteId: c.id,
      placement: 'before'
    });
    expect(await titles(db.id)).toEqual(['A', 'C', 'B']);
  });

  test('reorder_database_row refuses stale versions, foreign anchors and itself', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id);
    const other = await createDatabaseFor((await note('Other')).id);
    const a = await row(db.id, 'A');
    const b = await row(db.id, 'B');
    const stranger = await row(other.id, 'Stranger');
    const reorder = (args: Record<string, unknown>) =>
      call('reorder_database_row', {
        databaseId: db.id,
        noteId: a.id,
        expectedVersion: a.version,
        anchorNoteId: b.id,
        placement: 'after',
        ...args
      });
    expect(errorCode(await reorder({ expectedVersion: 9 }))).toBe('conflict');
    expect(errorCode(await reorder({ anchorNoteId: stranger.id }))).toBe(
      'not_found'
    );
    expect(errorCode(await reorder({ anchorNoteId: a.id }))).toBe(
      'validation_failed'
    );
    expect(errorCode(await reorder({ noteId: stranger.id }))).toBe('conflict');
    expect(await titles(db.id)).toEqual(['A', 'B']);
  });

  test('move_row_to_database puts the row last in the target', async () => {
    const host = await note('Host');
    const source = await createDatabaseFor(host.id);
    const target = await createDatabaseFor((await note('Target')).id);
    const task = await row(source.id, 'Moved');
    await row(target.id, 'First');
    await row(target.id, 'Second');
    await call('move_row_to_database', {
      noteId: task.id,
      targetDatabaseId: target.id,
      expectedVersion: task.version
    });
    expect(await titles(target.id)).toEqual(['First', 'Second', 'Moved']);
  });
});

describe('moving and unlinking rows', () => {
  test('move_row_to_database keeps values and moves ordinary children back to the old parent', async () => {
    const oldHost = await note('Old host');
    const newHost = await note('New host');
    const source = await createDatabaseFor(oldHost.id, STANDARD_COLUMNS);
    const target = await createDatabaseFor(newHost.id, STANDARD_COLUMNS);
    const task = await row(source.id);
    const notes = columnId(source, 'Notes');
    await call('update_row_properties', {
      noteId: task.id,
      expectedVersion: 1,
      properties: { [notes]: 'kept' }
    });
    const child = await note('Ordinary child');
    await call('move_note_to_parent', {
      id: child.id,
      expectedVersion: 1,
      parentId: task.id
    });

    // Moving the child under the row wrote its page marker there (version 3).
    const moved = structured(
      await call('move_row_to_database', {
        noteId: task.id,
        targetDatabaseId: target.id,
        expectedVersion: 3
      })
    ).note;
    expect(moved).toMatchObject({
      parentId: newHost.id,
      databaseId: target.id,
      version: 4
    });
    expect(moved.properties[notes]).toBe('kept');
    const childAfter = structured(
      await call('get_note', { id: child.id })
    ).note;
    expect(childAfter.parentId).toBe(oldHost.id);
  });

  test('move_row_to_database refuses to move a row into a database it hosts', async () => {
    const host = await note('Host');
    const source = await createDatabaseFor(host.id);
    const task = await row(source.id);
    const innerDatabase = await createDatabaseFor(task.id);
    // Embedding the inner database fence bumped task.version from 1 to 2.
    const taskVersion = structured(await call('get_note', { id: task.id })).note
      .version;
    expect(
      errorCode(
        await call('move_row_to_database', {
          noteId: task.id,
          targetDatabaseId: innerDatabase.id,
          expectedVersion: taskVersion
        })
      )
    ).toBe('validation_failed');
    expect(
      structured(await call('get_note', { id: task.id })).note.databaseId
    ).toBe(source.id);
  });

  test('move_row_to_database reports stale versions and missing targets', async () => {
    const host = await note('Host');
    const source = await createDatabaseFor(host.id);
    const task = await row(source.id);
    expect(
      errorCode(
        await call('move_row_to_database', {
          noteId: task.id,
          targetDatabaseId: source.id,
          expectedVersion: 9
        })
      )
    ).toBe('conflict');
    expect(
      errorCode(
        await call('move_row_to_database', {
          noteId: task.id,
          targetDatabaseId: crypto.randomUUID(),
          expectedVersion: 1
        })
      )
    ).toBe('not_found');
  });

  test('unlink_row keeps the page under the host with its values and moves children to the host', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const task = await row(db.id);
    const notes = columnId(db, 'Notes');
    await call('update_row_properties', {
      noteId: task.id,
      expectedVersion: 1,
      properties: { [notes]: 'kept' }
    });
    const child = await note('Child');
    await call('move_note_to_parent', {
      id: child.id,
      expectedVersion: 1,
      parentId: task.id
    });

    // Moving the child under the row wrote its page marker there (version 3).
    const unlinked = structured(
      await call('unlink_row', { noteId: task.id, expectedVersion: 3 })
    ).note;
    expect(unlinked).toMatchObject({
      databaseId: null,
      parentId: host.id,
      version: 4
    });
    expect(unlinked.properties[notes]).toBe('kept');
    expect(
      structured(await call('get_note', { id: child.id })).note.parentId
    ).toBe(host.id);
  });

  test('unlink_row rejects ordinary pages and stale versions', async () => {
    const page = await note('Plain');
    expect(
      errorCode(
        await call('unlink_row', { noteId: page.id, expectedVersion: 1 })
      )
    ).toBe('validation_failed');
    const host = await note('Host');
    const db = await createDatabaseFor(host.id);
    const task = await row(db.id);
    expect(
      errorCode(
        await call('unlink_row', { noteId: task.id, expectedVersion: 7 })
      )
    ).toBe('conflict');
  });
});

describe('deleting databases and schema changes', () => {
  test('delete_database turns its rows into ordinary pages and keeps their values', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const task = await row(db.id);
    const notes = columnId(db, 'Notes');
    await call('update_row_properties', {
      noteId: task.id,
      expectedVersion: 1,
      properties: { [notes]: 'kept' }
    });

    expect(
      structured(await call('delete_database', { databaseId: db.id })).deleted
    ).toBe(true);
    const page = structured(await call('get_note', { id: task.id })).note;
    expect(page).toMatchObject({ databaseId: null, parentId: host.id });
    expect(page.properties[notes]).toBe('kept');
    expect(
      errorCode(await call('delete_database', { databaseId: db.id }))
    ).toBe('not_found');
  });

  test('every schema change bumps schemaVersion once and stale versions conflict', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Status', type: 'select', options: ['Todo'] }
    ]);
    const status = columnId(db, 'Status');

    const added = structured(
      await call('add_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        name: 'Notes',
        type: 'text'
      })
    ).database;
    expect([added.schemaVersion, added.columns.length]).toEqual([2, 2]);
    const renamed = structured(
      await call('rename_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 2,
        columnId: status,
        name: 'State'
      })
    ).database;
    expect(renamed.schemaVersion).toBe(3);
    expect(renamed.columns[0]!.name).toBe('State');
    const options = structured(
      await call('update_database_column_options', {
        databaseId: db.id,
        expectedSchemaVersion: 3,
        columnId: status,
        options: ['Todo', 'Done']
      })
    ).database;
    expect(options.columns[0]!.options).toEqual(['Todo', 'Done']);
    const reordered = structured(
      await call('reorder_database_columns', {
        databaseId: db.id,
        expectedSchemaVersion: 4,
        columnIds: [...options.columns]
          .reverse()
          .map((column: { id: string }) => column.id)
      })
    ).database;
    expect(reordered.columns[0]!.name).toBe('Notes');
    const renamedDb = structured(
      await call('rename_database', {
        databaseId: db.id,
        expectedSchemaVersion: 5,
        name: 'Work'
      })
    ).database;
    expect(renamedDb).toMatchObject({ name: 'Work', schemaVersion: 6 });

    expect(
      errorCode(
        await call('rename_database', {
          databaseId: db.id,
          expectedSchemaVersion: 1,
          name: 'Stale'
        })
      )
    ).toBe('conflict');
    expect(
      errorCode(
        await call('reorder_database_columns', {
          databaseId: db.id,
          expectedSchemaVersion: 6,
          columnIds: [status]
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('add_database_column', {
          databaseId: db.id,
          expectedSchemaVersion: 6,
          name: 'Bad',
          type: 'select',
          options: ['a', 'a']
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('update_database_column_options', {
          databaseId: db.id,
          expectedSchemaVersion: 6,
          columnId: crypto.randomUUID(),
          options: ['x']
        })
      )
    ).toBe('not_found');
  });

  test('select options carry colors that name-only updates keep', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Status', type: 'select', options: ['Todo', 'Done'] }
    ]);
    const status = columnId(db, 'Status');
    expect(db.columns[0]!.optionColors).toEqual({
      Todo: 'default',
      Done: 'default'
    });

    const colored = structured(
      await call('update_database_column_options', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        columnId: status,
        options: ['Todo', 'Done'],
        optionColors: { Done: 'green' }
      })
    ).database;
    expect(colored.columns[0]!.optionColors).toEqual({
      Todo: 'default',
      Done: 'green'
    });
    const stored = database
      .query<{ schema: string }, [string]>(
        'SELECT schema FROM databases WHERE id = ?'
      )
      .get(db.id);
    expect(JSON.parse(stored?.schema ?? '[]')[0]).toMatchObject({
      options: ['Todo', 'Done'],
      optionColors: { Done: 'green' }
    });

    const legacy = structured(
      await call('update_database_column_options', {
        databaseId: db.id,
        expectedSchemaVersion: 2,
        columnId: status,
        options: ['Done', 'Later']
      })
    ).database;
    expect(legacy.columns[0]!.options).toEqual(['Done', 'Later']);
    expect(legacy.columns[0]!.optionColors).toEqual({
      Done: 'green',
      Later: 'default'
    });
    const fetched = structured(
      await call('get_database', { databaseId: db.id })
    ).database;
    expect(fetched.columns[0]!.optionColors).toEqual(
      legacy.columns[0]!.optionColors
    );

    for (const optionColors of [{ Done: 'brown' }, { Nope: 'red' }]) {
      expect(
        errorCode(
          await call('update_database_column_options', {
            databaseId: db.id,
            expectedSchemaVersion: 3,
            columnId: status,
            options: ['Done'],
            optionColors
          })
        )
      ).toBe('validation_failed');
    }
  });

  test('a schema written before colors reads every option as default', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Status', type: 'select', options: ['Todo'] }
    ]);
    const status = columnId(db, 'Status');
    database.query('UPDATE databases SET schema = ?2 WHERE id = ?1').run(
      db.id,
      JSON.stringify([
        {
          id: status,
          name: 'Status',
          type: 'select',
          options: ['Todo', 'Done'],
          optionColors: { Done: 'magenta' }
        }
      ])
    );
    const read = structured(
      await call('get_database', { databaseId: db.id })
    ).database;
    expect(read.columns[0]!.optionColors).toEqual({
      Todo: 'default',
      Done: 'default'
    });
  });

  test('renaming a select option renames the values of its rows', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Status', type: 'select', options: ['Todo', 'Done'] }
    ]);
    const status = columnId(db, 'Status');
    await call('update_database_column_options', {
      databaseId: db.id,
      expectedSchemaVersion: 1,
      columnId: status,
      options: ['Todo', 'Done'],
      optionColors: { Done: 'green' }
    });
    const done = await row(db.id, 'Shipped');
    const todo = await row(db.id, 'Open');
    for (const [task, value] of [
      [done, 'Done'],
      [todo, 'Todo']
    ] as const) {
      const updated = await call('update_row_properties', {
        noteId: task.id,
        expectedVersion: 1,
        properties: { [status]: value }
      });
      expect(updated.isError).toBeFalsy();
    }

    const renamed = structured(
      await call('rename_database_select_option', {
        databaseId: db.id,
        expectedSchemaVersion: 2,
        columnId: status,
        name: 'Done',
        newName: ' Shipped '
      })
    ).database;
    expect(renamed.schemaVersion).toBe(3);
    expect(renamed.columns[0]!.options).toEqual(['Todo', 'Shipped']);
    expect(renamed.columns[0]!.optionColors).toEqual({
      Todo: 'default',
      Shipped: 'green'
    });
    const rows = structured(
      await call('list_database_rows', { databaseId: db.id })
    ).rows;
    const byTitle = new Map(rows.map(entry => [entry.title, entry]));
    expect(byTitle.get('Shipped')).toMatchObject({
      version: 3,
      invalidColumnIds: [],
      properties: { [status]: 'Shipped' }
    });
    expect(byTitle.get('Open')).toMatchObject({
      version: 2,
      properties: { [status]: 'Todo' }
    });

    const attempt = (name: string, newName: string, version = 3) =>
      call('rename_database_select_option', {
        databaseId: db.id,
        expectedSchemaVersion: version,
        columnId: status,
        name,
        newName
      });
    expect(errorCode(await attempt('Shipped', 'Todo'))).toBe(
      'validation_failed'
    );
    expect(errorCode(await attempt('Missing', 'Other'))).toBe('not_found');
    expect(errorCode(await attempt('Todo', '  '))).toBe('validation_failed');
    expect(errorCode(await attempt('Todo', 'Later', 2))).toBe('conflict');
  });

  test('deleting a column keeps its stored values in the rows', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const task = await row(db.id);
    const notes = columnId(db, 'Notes');
    await call('update_row_properties', {
      noteId: task.id,
      expectedVersion: 1,
      properties: { [notes]: 'kept' }
    });

    const after = structured(
      await call('delete_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        columnId: notes
      })
    ).database;
    expect(
      after.columns.find((column: { id: string }) => column.id === notes)
    ).toBeUndefined();
    const listed = structured(
      await call('list_database_rows', { databaseId: db.id })
    );
    expect(listed.rows[0]!.properties[notes]).toBe('kept');
    expect(listed.rows[0]!.invalidColumnIds).toEqual([]);
  });
});

describe('note parents (create_note.parentId and move_note_to_parent)', () => {
  test('create_note accepts a parent and rejects an unknown one', async () => {
    const host = await note('Host');
    const child = await note('Child', host.id);
    expect(child.parentId).toBe(host.id);
    expect(child.databaseId).toBeNull();
    const listed = structured(await call('list_notes')) as unknown as {
      notes: NoteDto[];
    };
    expect(
      listed.notes.find(candidate => candidate.id === child.id)?.parentId
    ).toBe(host.id);
    expect(
      errorCode(
        await call('create_note', {
          title: 'Orphan',
          parentId: crypto.randomUUID()
        })
      )
    ).toBe('not_found');
  });

  test('move_note_to_parent reparents, detaches, and rejects cycles and stale versions', async () => {
    const root = await note('Root');
    const mid = await note('Mid', root.id);
    const leaf = await note('Leaf', mid.id);

    const moved = structured(
      await call('move_note_to_parent', {
        id: leaf.id,
        expectedVersion: 1,
        parentId: root.id
      })
    ).note;
    expect(moved).toMatchObject({ parentId: root.id, version: 2 });
    const detached = structured(
      await call('move_note_to_parent', {
        id: leaf.id,
        expectedVersion: 2,
        parentId: null
      })
    ).note;
    expect(detached.parentId).toBeNull();

    // Page markers bumped the root (mid's marker, then leaf's in and out).
    const rootVersion = structured(await call('get_note', { id: root.id })).note
      .version;
    expect(rootVersion).toBe(4);
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: root.id,
          expectedVersion: rootVersion,
          parentId: mid.id
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: root.id,
          expectedVersion: rootVersion,
          parentId: root.id
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: leaf.id,
          expectedVersion: 1,
          parentId: null
        })
      )
    ).toBe('conflict');
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: leaf.id,
          expectedVersion: 3,
          parentId: crypto.randomUUID()
        })
      )
    ).toBe('not_found');
  });

  test('move_note_to_parent refuses database rows', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id);
    const task = await row(db.id);
    const other = await note('Other');
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: task.id,
          expectedVersion: 1,
          parentId: other.id
        })
      )
    ).toBe('validation_failed');
  });

  test('deleting a parent deletes its children', async () => {
    const host = await note('Host');
    const child = await note('Child', host.id);
    await call('delete_note', { id: host.id });
    expect(errorCode(await call('get_note', { id: child.id }))).toBe(
      'not_found'
    );
  });
});

describe('list_databases', () => {
  test('returns empty when the workspace has no databases', async () => {
    await note('Lonely');
    const result = await call('list_databases');
    expect(result.isError).toBeFalsy();
    expect(structured(result).databases).toEqual([]);
  });

  test('lists databases of every host by name with host title and column count', async () => {
    const projects = await note('Projects');
    const clients = await note('Clients');
    const beta = await call('create_database', {
      hostNoteId: projects.id,
      name: 'beta',
      columns: []
    });
    expect(beta.isError).toBeFalsy();
    const alpha = await call('create_database', {
      hostNoteId: clients.id,
      name: 'Alpha',
      columns: [
        { name: 'Due', type: 'date' },
        { name: 'Notes', type: 'text' }
      ]
    });
    expect(alpha.isError).toBeFalsy();
    const alphaDto = structured(alpha).database;
    const betaDto = structured(beta).database;

    const result = await call('list_databases');
    expect(result.isError).toBeFalsy();
    expect(structured(result).databases).toEqual([
      {
        id: alphaDto.id,
        name: 'Alpha',
        hostNoteId: clients.id,
        hostTitle: 'Clients',
        schemaVersion: alphaDto.schemaVersion,
        columnCount: 2,
        rowCount: 0,
        createdAt: alphaDto.createdAt,
        updatedAt: alphaDto.updatedAt
      },
      {
        id: betaDto.id,
        name: 'beta',
        hostNoteId: projects.id,
        hostTitle: 'Projects',
        schemaVersion: betaDto.schemaVersion,
        columnCount: 0,
        rowCount: 0,
        createdAt: betaDto.createdAt,
        updatedAt: betaDto.updatedAt
      }
    ]);
  });
});

describe('row order, new column types and the table view', () => {
  async function setValues(
    task: NoteDto,
    properties: Record<string, unknown>
  ): Promise<CallToolResult> {
    const current = structured(await call('get_note', { id: task.id }));
    return call('update_row_properties', {
      noteId: task.id,
      expectedVersion: current.note.version,
      properties
    });
  }

  test('list_database_rows lists rows in creation order and editing never moves them', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const first = await row(db.id, 'First');
    const second = await row(db.id, 'Second');
    const third = await row(db.id, 'Third');
    [first, second, third].forEach((created, index) => {
      database.run('UPDATE notes SET created_at = ?1 WHERE id = ?2', [
        1000 + index,
        created.id
      ]);
    });
    const notes = columnId(db, 'Notes');
    expect((await setValues(first, { [notes]: 'edited' })).isError).toBeFalsy();
    const rows = structured(
      await call('list_database_rows', { databaseId: db.id })
    ).rows;
    expect(rows.map(listed => listed.title)).toEqual([
      'First',
      'Second',
      'Third'
    ]);
  });

  test('validates url, email and phone values; switching with text keeps them', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Link', type: 'url' },
      { name: 'Mail', type: 'email' },
      { name: 'Tel', type: 'phone' }
    ]);
    const link = columnId(db, 'Link');
    const mail = columnId(db, 'Mail');
    const tel = columnId(db, 'Tel');
    const contact = await row(db.id, 'Contact');
    for (const [key, bad] of [
      [link, 'example.com'],
      [link, 'ftp://example.com'],
      [mail, 'a@b'],
      [mail, 'a b@c.co'],
      [tel, 'call me'],
      [tel, '+-()']
    ] as const) {
      expect(errorCode(await setValues(contact, { [key]: bad }))).toBe(
        'validation_failed'
      );
    }
    const saved = await setValues(contact, {
      [link]: 'HTTPS://example.com/a?b#c',
      [mail]: 'first.last+tag@mail.example.org',
      [tel]: '+1 (555) 010-0000'
    });
    expect(saved.isError).toBeFalsy();

    const toText = await call('change_database_column_type', {
      databaseId: db.id,
      expectedSchemaVersion: 1,
      columnId: link,
      type: 'text'
    });
    expect(toText.isError).toBeFalsy();
    expect((await setValues(contact, { [link]: 'plain' })).isError).toBeFalsy();
    const backToUrl = await call('change_database_column_type', {
      databaseId: db.id,
      expectedSchemaVersion: 2,
      columnId: link,
      type: 'url'
    });
    expect(backToUrl.isError).toBeFalsy();
    const listed = structured(
      await call('list_database_rows', { databaseId: db.id })
    ).rows[0];
    expect(listed?.invalidColumnIds).toEqual([link]);
    expect(listed?.properties[link]).toBe('plain');
  });

  test('created_time and last_edited_time are read-only and ignore leftover values', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Notes', type: 'text' }
    ]);
    const notes = columnId(db, 'Notes');
    const task = await row(db.id, 'Task');
    expect((await setValues(task, { [notes]: 'kept' })).isError).toBeFalsy();
    const changed = await call('change_database_column_type', {
      databaseId: db.id,
      expectedSchemaVersion: 1,
      columnId: notes,
      type: 'created_time'
    });
    expect(changed.isError).toBeFalsy();
    for (const value of ['2024-01-01', null]) {
      expect(errorCode(await setValues(task, { [notes]: value }))).toBe(
        'validation_failed'
      );
    }
    const added = structured(
      await call('add_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 2,
        name: 'Edited',
        type: 'last_edited_time'
      })
    ).database;
    expect(
      errorCode(await setValues(task, { [columnId(added, 'Edited')]: 1 }))
    ).toBe('validation_failed');
    const listed = structured(
      await call('list_database_rows', { databaseId: db.id })
    ).rows[0];
    expect(listed?.invalidColumnIds).toEqual([]);
    expect(listed?.properties[notes]).toBe('kept');
  });

  test('add_database_column inserts at a position and rejects one out of range', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'A', type: 'text' },
      { name: 'B', type: 'text' }
    ]);
    const first = structured(
      await call('add_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        name: 'First',
        type: 'email',
        position: 0
      })
    ).database;
    expect(first.columns.map(column => column.name)).toEqual([
      'First',
      'A',
      'B'
    ]);
    for (const position of [4, -1]) {
      expect(
        errorCode(
          await call('add_database_column', {
            databaseId: db.id,
            expectedSchemaVersion: 2,
            name: 'Out',
            type: 'text',
            position
          })
        )
      ).toBe('validation_failed');
    }
    const appended = structured(
      await call('add_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 2,
        name: 'Last',
        type: 'phone',
        position: null
      })
    ).database;
    expect(appended.columns.at(-1)?.name).toBe('Last');
  });

  test('returns the app view pruned of deleted columns and keeps it across schema changes', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    expect(db.view).toEqual({ hiddenColumnIds: [], sort: null });
    expect(db.viewVersion).toBe(1);
    const notes = columnId(db, 'Notes');
    const due = columnId(db, 'Due');
    database.run(
      'UPDATE databases SET view = ?1, view_version = 3 WHERE id = ?2',
      [
        JSON.stringify({
          hiddenColumnIds: [notes, due, 'not-a-column'],
          sort: { key: due, direction: 'descending' }
        }),
        db.id
      ]
    );
    const read = structured(
      await call('get_database', { databaseId: db.id })
    ).database;
    expect(read.view).toEqual({
      hiddenColumnIds: [notes, due],
      sort: { key: due, direction: 'descending' }
    });
    expect(read.viewVersion).toBe(3);

    const deleted = structured(
      await call('delete_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        columnId: due
      })
    ).database;
    expect(deleted.view).toEqual({ hiddenColumnIds: [notes], sort: null });
    expect(deleted.viewVersion).toBe(3);
    const stored = database
      .query<{ view: string }, [string]>(
        'SELECT view FROM databases WHERE id = ?'
      )
      .get(db.id);
    expect(JSON.parse(stored?.view ?? '{}')).toMatchObject({
      sort: { key: due, direction: 'descending' }
    });
  });

  test('reads a view with column widths and never rewrites them', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, STANDARD_COLUMNS);
    const notes = columnId(db, 'Notes');
    const storedView = {
      hiddenColumnIds: [notes],
      columnWidths: { title: 320, [notes]: 180 }
    };
    database.run(
      'UPDATE databases SET view = ?1, view_version = 2 WHERE id = ?2',
      [JSON.stringify(storedView), db.id]
    );
    const read = structured(
      await call('get_database', { databaseId: db.id })
    ).database;
    expect(read.view).toEqual({ hiddenColumnIds: [notes], sort: null });

    const renamed = structured(
      await call('rename_database_column', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        columnId: notes,
        name: 'Details'
      })
    ).database;
    expect(renamed.viewVersion).toBe(2);
    const stored = database
      .query<{ view: string }, [string]>(
        'SELECT view FROM databases WHERE id = ?'
      )
      .get(db.id);
    expect(JSON.parse(stored?.view ?? '{}')).toEqual(storedView);
  });

  test('reads a column type written by a newer build and keeps it read-only', async () => {
    const host = await note('Host');
    const db = await createDatabaseFor(host.id, [
      { name: 'Notes', type: 'text' }
    ]);
    const notes = columnId(db, 'Notes');
    database.run(
      `UPDATE databases SET schema = replace(schema, '"type":"text"', '"type":"relation"') WHERE id = ?1`,
      [db.id]
    );
    const read = structured(
      await call('get_database', { databaseId: db.id })
    ).database;
    expect(read.columns[0]?.type).toBe('relation');
    expect(
      (await call('list_databases')).isError,
      'listing never fails on an unknown type'
    ).toBeFalsy();
    const task = await row(db.id, 'Task');
    expect(errorCode(await setValues(task, { [notes]: 'x' }))).toBe(
      'validation_failed'
    );
    const renamed = structured(
      await call('rename_database', {
        databaseId: db.id,
        expectedSchemaVersion: 1,
        name: 'Renamed'
      })
    ).database;
    expect(renamed.columns[0]?.type).toBe('relation');
  });
});
