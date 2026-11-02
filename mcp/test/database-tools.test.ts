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
}

interface DatabaseDto {
  id: string;
  hostNoteId: string;
  name: string;
  columns: ColumnDto[];
  schemaVersion: number;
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

    const moved = structured(
      await call('move_row_to_database', {
        noteId: task.id,
        targetDatabaseId: target.id,
        expectedVersion: 2
      })
    ).note;
    expect(moved).toMatchObject({
      parentId: newHost.id,
      databaseId: target.id,
      version: 3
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
    expect(
      errorCode(
        await call('move_row_to_database', {
          noteId: task.id,
          targetDatabaseId: innerDatabase.id,
          expectedVersion: 1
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

    const unlinked = structured(
      await call('unlink_row', { noteId: task.id, expectedVersion: 2 })
    ).note;
    expect(unlinked).toMatchObject({
      databaseId: null,
      parentId: host.id,
      version: 3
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

    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: root.id,
          expectedVersion: 1,
          parentId: mid.id
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('move_note_to_parent', {
          id: root.id,
          expectedVersion: 1,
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
        columnCount: 2
      },
      {
        id: betaDto.id,
        name: 'beta',
        hostNoteId: projects.id,
        hostTitle: 'Projects',
        schemaVersion: betaDto.schemaVersion,
        columnCount: 0
      }
    ]);
  });
});
