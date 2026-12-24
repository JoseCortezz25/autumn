import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { openDatabase } from '../src/db/connection';
import {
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

function structured<T = Record<string, unknown>>(result: CallToolResult): T {
  return (result.structuredContent ?? {}) as T;
}

function errorCode(result: CallToolResult): unknown {
  expect(result.isError).toBe(true);
  return structured<{ error?: { code?: unknown } }>(result).error?.code;
}

describe('notes primitives and filters', () => {
  test('list_notes supports parentId, recursive, kind, pinnedOnly, sorting and pagination', async () => {
    const group = structured<{ group: { id: string } }>(
      await call('create_group', { name: 'Engineering' })
    ).group;
    const root = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Architecture', groupId: group.id })
    ).note;
    const child = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Backend', parentId: root.id })
    ).note;
    const grandChild = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'SQLite', parentId: child.id })
    ).note;
    const loose = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Scratchpad' })
    ).note;
    const db = structured<{ database: { id: string } }>(
      await call('create_database', { hostNoteId: root.id, name: 'Tasks' })
    ).database;
    const row = structured<{ note: { id: string } }>(
      await call('create_database_row', { databaseId: db.id, title: 'Fix bug' })
    ).note;
    await call('pin_note', { id: child.id });

    // Top-level only excludes subpages and database rows.
    const topLevel = structured<{
      notes: { id: string }[];
      total: number;
      hasMore: boolean;
    }>(await call('list_notes', { kind: 'top_level', sortBy: 'title' }));
    expect(topLevel.notes.map(n => n.id)).toEqual([root.id, loose.id]);
    expect(topLevel.total).toBe(2);
    expect(topLevel.hasMore).toBe(false);

    // Direct children vs recursive descendants of root.
    const directSubpages = structured<{ notes: { id: string }[] }>(
      await call('list_notes', { parentId: root.id, kind: 'subpage' })
    );
    expect(directSubpages.notes.map(n => n.id)).toEqual([child.id]);

    const recursiveSubpages = structured<{ notes: { id: string }[] }>(
      await call('list_notes', {
        parentId: root.id,
        recursive: true,
        kind: 'subpage',
        sortBy: 'title'
      })
    );
    expect(recursiveSubpages.notes.map(n => n.id)).toEqual([
      child.id,
      grandChild.id
    ]);

    // Recursive group filter finds subpages and rows inside that group.
    const groupRecursive = structured<{ notes: { id: string }[] }>(
      await call('list_notes', { groupId: group.id, recursive: true })
    );
    expect(groupRecursive.notes.map(n => n.id).sort()).toEqual(
      [root.id, child.id, grandChild.id, row.id].sort()
    );

    // Database row filter & pinned filter & pagination.
    const dbRows = structured<{ notes: { id: string }[] }>(
      await call('list_notes', { databaseId: db.id, kind: 'database_row' })
    );
    expect(dbRows.notes.map(n => n.id)).toEqual([row.id]);

    const pinned = structured<{ notes: { id: string }[] }>(
      await call('list_notes', { pinnedOnly: true })
    );
    expect(pinned.notes.map(n => n.id)).toEqual([child.id]);

    const page1 = structured<{
      notes: { id: string }[];
      total: number;
      hasMore: boolean;
    }>(await call('list_notes', { sortBy: 'title', limit: 2, offset: 0 }));
    expect(page1.notes).toHaveLength(2);
    expect(page1.total).toBe(5);
    expect(page1.hasMore).toBe(true);
  });

  test('search_notes supports diacritic folding, tokens vs exact, properties, ranking and filters', async () => {
    const host = structured<{ note: { id: string } }>(
      await call('create_note', {
        title: 'Reunión semanal',
        content: 'Hablamos de arquitectura y despliegue.'
      })
    ).note;
    const mention = structured<{ note: { id: string } }>(
      await call('create_note', {
        title: 'Otros apuntes',
        content: 'Revisar la reunión semanal con el equipo.'
      })
    ).note;
    const db = structured<{ database: { id: string } }>(
      await call('create_database', {
        hostNoteId: host.id,
        name: 'Backlog',
        columns: [{ name: 'Owner', type: 'text' }]
      })
    ).database;
    const row = structured<{ note: { id: string } }>(
      await call('create_database_row', {
        databaseId: db.id,
        title: 'Tarea MCP',
        properties: { Owner: 'Sofía' }
      })
    ).note;

    // Diacritic-insensitive + title-first ranking.
    const diacritic = structured<{
      results: { id: string; title: string }[];
      total: number;
    }>(await call('search_notes', { query: 'reunion semanal' }));
    expect(diacritic.results.map(r => r.id)).toEqual([host.id, mention.id]);
    expect(diacritic.total).toBe(2);

    // Multi-token across non-contiguous words vs exact phrase.
    const tokens = structured<{ results: { id: string }[] }>(
      await call('search_notes', { query: 'arquitectura despliegue' })
    );
    expect(tokens.results.map(r => r.id)).toEqual([host.id]);

    const exact = structured<{ results: { id: string }[] }>(
      await call('search_notes', {
        query: 'arquitectura despliegue',
        matchMode: 'exact'
      })
    );
    expect(exact.results).toEqual([]);

    // Property search with diacritic folding.
    const byProp = structured<{ results: { id: string }[] }>(
      await call('search_notes', { query: 'sofia', scope: 'properties' })
    );
    expect(byProp.results.map(r => r.id)).toEqual([row.id]);
  });

  test('get_note with includeRelations and get_note_tree return full structural context', async () => {
    const group = structured<{ group: { id: string } }>(
      await call('create_group', { name: 'Product' })
    ).group;
    const root = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Roadmap', groupId: group.id })
    ).note;
    const child = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Q4', parentId: root.id })
    ).note;
    const grand = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Launch', parentId: child.id })
    ).note;
    const db = structured<{ database: { id: string } }>(
      await call('create_database', { hostNoteId: child.id, name: 'Milestones' })
    ).database;
    await call('create_database_row', { databaseId: db.id, title: 'Beta' });

    const meetingId = crypto.randomUUID();
    database
      .query(
        'INSERT INTO meetings (id, title, status, kind, note_id, notes, created_at, updated_at) ' +
          "VALUES (?1, 'Kickoff', 'ended', 'virtual', ?2, '', 10, 20)"
      )
      .run(meetingId, child.id);

    const relResult = structured<{
      note: { id: string };
      relations: {
        ancestors: { id: string; title: string }[];
        children: { id: string; title: string }[];
        databases: { id: string; name: string; columnCount: number; rowCount: number }[];
        meetings: {
          id: string;
          title: string;
          status: string;
          kind: string;
          segmentCount: number;
        }[];
      };
    }>(await call('get_note', { id: child.id, includeRelations: true }));
    expect(relResult.relations.ancestors).toEqual([
      { id: root.id, title: 'Roadmap' }
    ]);
    expect(relResult.relations.children.map(c => c.id)).toEqual([grand.id]);
    expect(relResult.relations.databases).toEqual([
      { id: db.id, name: 'Milestones', columnCount: 0, rowCount: 1 }
    ]);
    expect(relResult.relations.meetings).toEqual([
      {
        id: meetingId,
        title: 'Kickoff',
        status: 'ended',
        kind: 'virtual',
        segmentCount: 0
      }
    ]);

    const tree = structured<{
      groups: { id: string; name: string }[];
      nodes: {
        id: string;
        children: {
          id: string;
          databases: { id: string; rowCount: number }[];
          meetings: { id: string }[];
          children: { id: string }[];
        }[];
      }[];
    }>(await call('get_note_tree', { groupId: group.id }));
    expect(tree.groups).toHaveLength(1);
    expect(tree.nodes).toHaveLength(1);
    expect(tree.nodes[0]?.id).toBe(root.id);
    expect(tree.nodes[0]?.children[0]?.id).toBe(child.id);
    expect(tree.nodes[0]?.children[0]?.databases[0]?.rowCount).toBe(1);
    expect(tree.nodes[0]?.children[0]?.meetings[0]?.id).toBe(meetingId);
    expect(tree.nodes[0]?.children[0]?.children[0]?.id).toBe(grand.id);
  });

  test('patch_note performs targeted replacement, guards version, and rebuilds links', async () => {
    const target = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Target' })
    ).note;
    const host = structured<{ note: { id: string; version: number } }>(
      await call('create_note', {
        title: 'Doc',
        content: 'Intro\nTODO: fill me\nFooter'
      })
    ).note;

    const patched = structured<{
      note: { version: number };
      replacements: number;
    }>(
      await call('patch_note', {
        id: host.id,
        expectedVersion: host.version,
        oldText: 'TODO: fill me',
        newText: 'See [[Target]]'
      })
    );
    expect(patched.replacements).toBe(1);
    expect(patched.note.version).toBe(2);

    const updated = structured<{ note: { content: string } }>(
      await call('get_note', { id: host.id })
    ).note;
    expect(updated.content).toBe('Intro\nSee [[Target]]\nFooter');

    // Backlinks updated in the same transaction.
    const backlinks = structured<{ backlinks: { note: { id: string } }[] }>(
      await call('get_backlinks', { id: target.id })
    ).backlinks;
    expect(backlinks.map(b => b.note.id)).toEqual([host.id]);

    // Missing text and stale version errors.
    expect(
      errorCode(
        await call('patch_note', {
          id: host.id,
          expectedVersion: 2,
          oldText: 'nonexistent',
          newText: 'x'
        })
      )
    ).toBe('validation_failed');
    expect(
      errorCode(
        await call('patch_note', {
          id: host.id,
          expectedVersion: 1,
          oldText: 'Intro',
          newText: 'Start'
        })
      )
    ).toBe('conflict');
  });

  test('get_note_graph with includeHierarchy includes parent and database edges', async () => {
    const root = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Root' })
    ).note;
    const child = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Child', parentId: root.id })
    ).note;
    const db = structured<{ database: { id: string } }>(
      await call('create_database', { hostNoteId: root.id, name: 'Items' })
    ).database;
    const row = structured<{ note: { id: string } }>(
      await call('create_database_row', { databaseId: db.id, title: 'Item 1' })
    ).note;

    const graph = structured<{
      edges: { source: string; target: string; kind?: string }[];
    }>(await call('get_note_graph', { includeHierarchy: true }));
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'parent' }),
        expect.objectContaining({ kind: 'database' })
      ])
    );
    expect(
      graph.edges.some(
        e =>
          e.kind === 'parent' &&
          [e.source, e.target].sort().join(',') === [root.id, child.id].sort().join(',')
      )
    ).toBe(true);
    expect(
      graph.edges.some(
        e =>
          e.kind === 'database' &&
          [e.source, e.target].sort().join(',') === [root.id, row.id].sort().join(',')
      )
    ).toBe(true);
  });
});

describe('database primitives, fences, filters and views', () => {
  test('create_database embeds autumn-database fence and delete_database removes it', async () => {
    const host = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Hub', content: '# Hub' })
    ).note;
    const db = structured<{ database: { id: string } }>(
      await call('create_database', {
        hostNoteId: host.id,
        name: 'Board',
        columns: [
          {
            name: 'Status',
            type: 'select',
            options: ['Todo', 'Done'],
            optionColors: { Done: 'green' }
          }
        ]
      })
    ).database;

    const hostAfterCreate = structured<{
      note: { content: string; version: number };
    }>(await call('get_note', { id: host.id })).note;
    expect(hostAfterCreate.content).toBe(
      `# Hub\n\n\`\`\`autumn-database\n${db.id}\n\`\`\``
    );
    expect(hostAfterCreate.version).toBe(2);
    expect(SERVER_INSTRUCTIONS).toContain('autumn-database');

    await call('delete_database', { databaseId: db.id });
    const hostAfterDelete = structured<{ note: { content: string } }>(
      await call('get_note', { id: host.id })
    ).note;
    expect(hostAfterDelete.content).toBe('# Hub');
  });

  test('one-shot create_database_row, column-name properties, filtered list_database_rows and update_database_view', async () => {
    const host = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Projects' })
    ).note;
    const db = structured<{
      database: { id: string; viewVersion: number; columns: { id: string; name: string }[] };
    }>(
      await call('create_database', {
        hostNoteId: host.id,
        name: 'Sprint',
        columns: [
          { name: 'Status', type: 'select', options: ['Todo', 'Done'] },
          { name: 'Points', type: 'number' }
        ]
      })
    ).database;

    const r1 = structured<{ note: { id: string; version: number; content: string } }>(
      await call('create_database_row', {
        databaseId: db.id,
        title: 'Alpha',
        content: 'Detailed spec',
        properties: { Status: 'Todo', Points: 8 }
      })
    ).note;
    expect(r1.content).toBe('Detailed spec');

    const r2 = structured<{ note: { id: string } }>(
      await call('create_database_row', {
        databaseId: db.id,
        title: 'Beta',
        properties: { Status: 'Done', Points: 3 },
        anchorNoteId: r1.id,
        placement: 'before'
      })
    ).note;

    // Manual order has Beta before Alpha because of anchor placement.
    const manual = structured<{
      rows: { id: string; content?: string }[];
      total: number;
    }>(
      await call('list_database_rows', {
        databaseId: db.id,
        includeContent: false
      })
    );
    expect(manual.rows.map(r => r.id)).toEqual([r2.id, r1.id]);
    expect(manual.rows[0]).not.toHaveProperty('content');

    // Filter by column name + numeric operator.
    const filtered = structured<{ rows: { id: string }[]; total: number }>(
      await call('list_database_rows', {
        databaseId: db.id,
        includeContent: false,
        filters: [
          { column: 'Status', operator: 'eq', value: 'Todo' },
          { column: 'Points', operator: 'gte', value: 5 }
        ]
      })
    );
    expect(filtered.rows.map(r => r.id)).toEqual([r1.id]);
    expect(filtered.total).toBe(1);

    // Update view sort & hidden columns, then list with applyViewSort.
    const updatedDb = structured<{
      database: { viewVersion: number; view: { sort: { key: string; direction: string } | null } };
    }>(
      await call('update_database_view', {
        databaseId: db.id,
        expectedViewVersion: db.viewVersion,
        sort: { key: 'Points', direction: 'descending' }
      })
    ).database;
    expect(updatedDb.viewVersion).toBe(2);

    const sorted = structured<{ rows: { id: string }[] }>(
      await call('list_database_rows', {
        databaseId: db.id,
        includeContent: false,
        applyViewSort: true
      })
    );
    expect(sorted.rows.map(r => r.id)).toEqual([r1.id, r2.id]);

    // Filter list_databases by hostNoteId and query.
    const listed = structured<{
      databases: { id: string; rowCount: number }[];
      total: number;
    }>(await call('list_databases', { hostNoteId: host.id, query: 'spr' }));
    expect(listed.total).toBe(1);
    expect(listed.databases[0]?.rowCount).toBe(2);
  });
});

describe('meetings and images read primitives', () => {
  test('list_meetings filters by noteId, status, kind and searches transcripts', async () => {
    const note = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Weekly' })
    ).note;
    const m1 = crypto.randomUUID();
    const m2 = crypto.randomUUID();
    database
      .query(
        'INSERT INTO meetings (id, title, status, paused_at, kind, note_id, notes, created_at, updated_at) ' +
          "VALUES (?1, 'Design Review', 'ended', NULL, 'virtual', ?2, 'Agreed on colors', 100, 100)"
      )
      .run(m1, note.id);
    database
      .query(
        'INSERT INTO meetings (id, title, status, paused_at, kind, note_id, notes, created_at, updated_at) ' +
          "VALUES (?1, 'Standup', 'recording', 200, 'in_person', ?2, '', 200, 200)"
      )
      .run(m2, note.id);
    database
      .query(
        'INSERT INTO meeting_segments (meeting_id, position, start_ms, end_ms, text, source) ' +
          "VALUES (?1, 0, 0, 1000, 'Discussed SQLite indexing strategy', 'microphone')"
      )
      .run(m1);

    const paused = structured<{ meetings: { id: string; status: string }[] }>(
      await call('list_meetings', { status: 'paused' })
    );
    expect(paused.meetings).toHaveLength(1);
    expect(paused.meetings[0]?.id).toBe(m2);
    expect(paused.meetings[0]?.status).toBe('paused');

    const byTranscript = structured<{
      meetings: { id: string; snippet: string | null; segmentCount: number }[];
      total: number;
    }>(await call('list_meetings', { noteId: note.id, query: 'sqlite indexing' }));
    expect(byTranscript.total).toBe(1);
    expect(byTranscript.meetings[0]?.id).toBe(m1);
    expect(byTranscript.meetings[0]?.segmentCount).toBe(1);
    expect(byTranscript.meetings[0]?.snippet).toContain('SQLite indexing');
  });

  test('list_images and get_image return metadata and MCP image content block', async () => {
    const note = structured<{ note: { id: string } }>(
      await call('create_note', { title: 'Diagrams' })
    ).note;
    const imageId = crypto.randomUUID();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    database
      .query(
        'INSERT INTO images (id, note_id, mime, bytes, size, created_at) ' +
          "VALUES (?1, ?2, 'image/png', ?3, ?4, 1000)"
      )
      .run(imageId, note.id, bytes, bytes.byteLength);

    const listed = structured<{
      images: { id: string; mime: string; size: number }[];
      total: number;
    }>(await call('list_images', { noteId: note.id }));
    expect(listed.total).toBe(1);
    expect(listed.images[0]?.id).toBe(imageId);

    const fetched = await call('get_image', { id: imageId });
    expect(fetched.isError).toBeFalsy();
    const imageBlock = fetched.content.find(block => block.type === 'image');
    expect(imageBlock).toEqual({
      type: 'image',
      mimeType: 'image/png',
      data: Buffer.from(bytes).toString('base64')
    });
  });
});
