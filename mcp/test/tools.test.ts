import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { openDatabase } from '../src/db/connection';
import { createServer } from '../src/tools/create-server';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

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

function structured(result: CallToolResult): Record<string, unknown> {
  return (result.structuredContent ?? {}) as Record<string, unknown>;
}

function errorCode(result: CallToolResult): unknown {
  expect(result.isError).toBe(true);
  return (structured(result).error as { code?: unknown } | undefined)?.code;
}

describe('MCP tool surface', () => {
  test('exposes exactly the declared tools with correct annotations', async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map(tool => [tool.name, tool]));
    expect([...byName.keys()].sort()).toEqual(
      [
        'append_to_note',
        'create_group',
        'create_note',
        'delete_group',
        'delete_note',
        'get_note',
        'list_groups',
        'list_notes',
        'move_note_to_group',
        'rename_group',
        'search_notes',
        'update_note'
      ].sort()
    );
    for (const name of [
      'list_groups',
      'list_notes',
      'get_note',
      'search_notes'
    ]) {
      expect(byName.get(name)?.annotations?.readOnlyHint).toBe(true);
    }
    for (const name of ['delete_note', 'delete_group']) {
      expect(byName.get(name)?.annotations?.destructiveHint).toBe(true);
    }
    expect(byName.get('create_note')?.annotations?.destructiveHint).toBe(false);
    expect(byName.get('get_note')?.description).toContain('notacion-image://');
    expect(byName.get('update_note')?.inputSchema.required).toContain(
      'expectedVersion'
    );
  });

  test('create, read, and conflicting update round-trip with stable codes', async () => {
    const created = structured(
      await call('create_note', { title: 'Agent note', content: '# Hi' })
    ).note as { id: string; version: number };
    expect(created.version).toBe(1);

    const fetched = await call('get_note', { id: created.id });
    expect(fetched.isError).toBeUndefined();
    expect((structured(fetched).note as { content: string }).content).toBe(
      '# Hi'
    );

    const updated = await call('update_note', {
      id: created.id,
      expectedVersion: 1,
      content: 'new'
    });
    expect((structured(updated).note as { version: number }).version).toBe(2);

    const stale = await call('update_note', {
      id: created.id,
      expectedVersion: 1,
      content: 'stale'
    });
    expect(errorCode(stale)).toBe('conflict');
  });

  test('maps validation and missing entities to app error codes', async () => {
    expect(errorCode(await call('get_note', { id: 'not-a-uuid' }))).toBe(
      'validation_failed'
    );
    expect(errorCode(await call('get_note', { id: crypto.randomUUID() }))).toBe(
      'not_found'
    );
    expect(errorCode(await call('create_group', { name: '' }))).toBe(
      'validation_failed'
    );
  });

  test('delete_group leaves notes ungrouped', async () => {
    const group = structured(await call('create_group', { name: 'Work' }))
      .group as { id: string };
    const note = structured(
      await call('create_note', { title: 'N', groupId: group.id })
    ).note as { id: string };
    await call('delete_group', { id: group.id });
    const listed = structured(await call('list_notes', { ungrouped: true }))
      .notes as { id: string }[];
    expect(listed.map(item => item.id)).toEqual([note.id]);
  });
});
