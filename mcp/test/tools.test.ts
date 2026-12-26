import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { openDatabase } from '../src/db/connection';
import {
  DECLARED_TOOLS,
  SERVER_INSTRUCTIONS,
  createServer
} from '../src/tools/create-server';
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
        'add_database_column',
        'append_to_note',
        'change_database_column_type',
        'create_database',
        'create_database_row',
        'create_group',
        'create_note',
        'delete_database',
        'delete_database_column',
        'delete_group',
        'delete_note',
        'get_backlinks',
        'get_database',
        'get_image',
        'get_meeting',
        'get_note',
        'get_note_graph',
        'get_note_tree',
        'list_database_rows',
        'list_databases',
        'list_groups',
        'list_images',
        'list_meetings',
        'list_notes',
        'move_note_to_group',
        'move_note_to_parent',
        'move_row_to_database',
        'patch_note',
        'pin_note',
        'rename_database',
        'rename_database_column',
        'rename_database_select_option',
        'rename_group',
        'reorder_database_columns',
        'reorder_database_row',
        'search_notes',
        'set_note_icon',
        'unlink_row',
        'unpin_note',
        'update_database_column_options',
        'update_database_view',
        'update_note',
        'update_row_properties'
      ].sort()
    );
    for (const name of [
      'list_groups',
      'list_notes',
      'get_note',
      'get_note_tree',
      'search_notes',
      'get_backlinks',
      'get_note_graph',
      'list_meetings',
      'get_meeting',
      'list_images',
      'get_image'
    ]) {
      expect(byName.get(name)?.annotations?.readOnlyHint).toBe(true);
    }
    for (const name of ['delete_note', 'delete_group']) {
      expect(byName.get(name)?.annotations?.destructiveHint).toBe(true);
    }
    for (const name of ['pin_note', 'unpin_note']) {
      expect(byName.get(name)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      });
      expect(byName.get(name)?.inputSchema.required).toEqual(['id']);
    }
    expect(byName.get('set_note_icon')?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true
    });
    expect(byName.get('set_note_icon')?.inputSchema.required).toEqual([
      'id',
      'icon',
      'iconColor'
    ]);
    expect(byName.get('create_note')?.annotations?.destructiveHint).toBe(false);
    expect(byName.get('get_note')?.description).toContain('autumn-image://');
    expect(byName.get('update_note')?.inputSchema.required).toContain(
      'expectedVersion'
    );
    for (const name of ['create_note', 'update_note', 'append_to_note']) {
      expect(byName.get(name)?.description).toContain('[[Note title]]');
    }
  });

  test('instructions tell agents to keep meeting lines as they are', () => {
    expect(SERVER_INSTRUCTIONS).toContain('<!-- meeting: <meeting-id> -->');
    expect(SERVER_INSTRUCTIONS).toContain('get_meeting');
  });

  test('get_meeting reads a hosted meeting with its notes and transcript only', async () => {
    const note = structured(
      await call('create_note', { title: 'Weekly', content: '' })
    ).note as { id: string };
    const meetingId = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    database
      .query(
        'INSERT INTO meetings (id, title, status, paused_at, kind, note_id, notes, ' +
          'recording_file, created_at, updated_at) ' +
          "VALUES (?1, 'Sync', 'recording', 5, 'in_person', ?2, '- todo', 'x.wav', 1, 2)"
      )
      .run(meetingId, note.id);
    database
      .query(
        'INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, text, source) ' +
          "VALUES (?1, 1, 900, 1500, 'second', 'system'), (?1, 0, 0, 800, 'first', 'microphone')"
      )
      .run(meetingId);

    const meeting = structured(await call('get_meeting', { id: meetingId }))
      .meeting as Record<string, unknown>;
    expect(meeting).toMatchObject({
      id: meetingId,
      noteId: note.id,
      title: 'Sync',
      status: 'paused',
      kind: 'in_person',
      notes: '- todo',
      segments: [
        {
          startMs: 0,
          endMs: 800,
          speaker: null,
          source: 'microphone',
          text: 'first'
        },
        {
          startMs: 900,
          endMs: 1500,
          speaker: null,
          source: 'system',
          text: 'second'
        }
      ]
    });
    expect(JSON.stringify(meeting)).not.toContain('.wav');

    expect(errorCode(await call('get_meeting', { id: 'nope' }))).toBe(
      'validation_failed'
    );
    expect(
      errorCode(
        await call('get_meeting', {
          id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
        })
      )
    ).toBe('not_found');

    // A note whose meeting is paused cannot be deleted; once ended it can,
    // and the meeting and its transcript go with it.
    expect(errorCode(await call('delete_note', { id: note.id }))).toBe(
      'validation_failed'
    );
    database
      .query(
        "UPDATE meetings SET status = 'ended', paused_at = NULL WHERE id = ?1"
      )
      .run(meetingId);
    expect((await call('delete_note', { id: note.id })).isError).toBeFalsy();
    expect(errorCode(await call('get_meeting', { id: meetingId }))).toBe(
      'not_found'
    );
    const segments = database
      .query<{ count: number }, []>(
        'SELECT COUNT(*) AS count FROM meeting_segments'
      )
      .get();
    expect(segments?.count).toBe(0);
  });

  test('a live meeting in a child page protects the parent from delete_note', async () => {
    const parent = structured(
      await call('create_note', { title: 'Parent', content: '' })
    ).note as { id: string };
    const child = structured(
      await call('create_note', { title: 'Child', parentId: parent.id })
    ).note as { id: string };
    database
      .query(
        'INSERT INTO meetings (id, title, status, note_id, created_at, updated_at) ' +
          "VALUES ('2f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f', 'Live', 'recording', ?1, 1, 1)"
      )
      .run(child.id);
    expect(errorCode(await call('delete_note', { id: parent.id }))).toBe(
      'validation_failed'
    );
    expect((await call('get_note', { id: child.id })).isError).toBeFalsy();
  });

  test('linked notes expose backlinks and a graph', async () => {
    const target = structured(
      await call('create_note', { title: 'Target', content: '' })
    ).note as { id: string };
    const source = structured(
      await call('create_note', {
        title: 'Source',
        content: 'Points to [[target|the target]] and [[Missing]].'
      })
    ).note as { id: string };

    const backlinks = structured(await call('get_backlinks', { id: target.id }))
      .backlinks as {
      note: { id: string };
      snippet: string;
      linkCount: number;
    }[];
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]?.note.id).toBe(source.id);
    expect(backlinks[0]?.snippet).toContain('[[target|the target]]');

    const graph = structured(await call('get_note_graph')) as {
      nodes: { id: string; kind: string }[];
      edges: unknown[];
    };
    expect(graph.nodes.map(node => node.kind).sort()).toEqual([
      'ghost',
      'note',
      'note'
    ]);
    expect(graph.edges).toHaveLength(2);

    const local = structured(
      await call('get_note_graph', { noteId: target.id, depth: 1 })
    ) as { nodes: { id: string }[] };
    expect(local.nodes.map(node => node.id).sort()).toEqual(
      [source.id, target.id].sort()
    );
    expect(
      errorCode(await call('get_note_graph', { noteId: target.id, depth: 9 }))
    ).toBe('validation_failed');
    expect(
      errorCode(await call('get_backlinks', { id: crypto.randomUUID() }))
    ).toBe('not_found');

    // Renaming through MCP propagates like the app.
    await call('update_note', {
      id: target.id,
      expectedVersion: 1,
      title: 'Renamed'
    });
    const updated = structured(await call('get_note', { id: source.id }))
      .note as { content: string; version: number };
    expect(updated.content).toBe(
      'Points to [[Renamed|the target]] and [[Missing]].'
    );
    expect(updated.version).toBe(2);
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

  test('pin_note and unpin_note are idempotent metadata visible in every read', async () => {
    const created = structured(
      await call('create_note', { title: 'Pinned', content: 'body' })
    ).note as { id: string; version: number; updatedAt: number };
    expect(
      (
        structured(await call('get_note', { id: created.id })).note as {
          pinnedAt: unknown;
        }
      ).pinnedAt
    ).toBeNull();

    const pinned = structured(await call('pin_note', { id: created.id }))
      .note as { pinnedAt: number; version: number; updatedAt: number };
    expect(typeof pinned.pinnedAt).toBe('number');
    expect([pinned.version, pinned.updatedAt]).toEqual([
      created.version,
      created.updatedAt
    ]);
    await Bun.sleep(3);
    const again = structured(await call('pin_note', { id: created.id }))
      .note as { pinnedAt: number };
    expect(again.pinnedAt).toBe(pinned.pinnedAt);

    const listed = structured(await call('list_notes')).notes as {
      id: string;
      pinnedAt: number | null;
    }[];
    expect(listed.find(note => note.id === created.id)?.pinnedAt).toBe(
      pinned.pinnedAt
    );
    const found = structured(await call('search_notes', { query: 'body' }))
      .results as { id: string; pinnedAt: number | null }[];
    expect(found.map(note => note.pinnedAt)).toEqual([pinned.pinnedAt]);
    const read = structured(await call('get_note', { id: created.id }))
      .note as { pinnedAt: number; version: number };
    expect([read.pinnedAt, read.version]).toEqual([pinned.pinnedAt, 1]);

    // The version an editor holds still saves after a pin.
    const saved = structured(
      await call('update_note', {
        id: created.id,
        expectedVersion: created.version,
        content: 'edited'
      })
    ).note as { version: number; pinnedAt: number };
    expect([saved.version, saved.pinnedAt]).toEqual([2, pinned.pinnedAt]);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const unpinned = structured(await call('unpin_note', { id: created.id }))
        .note as { pinnedAt: unknown; version: number };
      expect([unpinned.pinnedAt, unpinned.version]).toEqual([null, 2]);
    }
    for (const name of ['pin_note', 'unpin_note']) {
      expect(errorCode(await call(name, { id: crypto.randomUUID() }))).toBe(
        'not_found'
      );
      expect(errorCode(await call(name, { id: 'not-a-uuid' }))).toBe(
        'validation_failed'
      );
    }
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

describe('note tool descriptions', () => {
  test('document the inline color syntax for reading and writing', () => {
    for (const name of ['get_note', 'create_note', 'update_note']) {
      const tool = DECLARED_TOOLS.find(item => item.name === name);
      expect(tool?.description).toContain('=={red:text}text==');
      expect(tool?.description).toContain('=={green}text==');
    }
  });
});

describe('server instructions', () => {
  test('document the Markdown agents can write, columns included', () => {
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    for (const syntax of [
      '==text==',
      '=={color:text}text==',
      '++text++',
      'autumn-image://',
      ':::: columns',
      '::: column',
      '::: {.column width="40%"}',
      '::::',
      '<!-- table-widths:',
      '<!-- table-style:'
    ]) {
      expect(SERVER_INSTRUCTIONS).toContain(syntax);
    }
  });
});
