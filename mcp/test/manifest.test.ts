import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MANIFEST_PATH } from '../scripts/manifest-path';
import { openDatabase } from '../src/db/connection';
import { createServer } from '../src/tools/create-server';
import {
  buildManifest,
  MANIFEST_FLAG,
  serializeManifest
} from '../src/tools/tool-manifest';
import { createTempDatabase } from './test-database';

const ENTRY_POINT = resolve(import.meta.dir, '../src/index.ts');

describe('tool manifest', () => {
  test('the generated file embedded by the app matches the declarations', () => {
    const committed = readFileSync(MANIFEST_PATH, 'utf8');
    // Fails when a tool changed without `pnpm mcp:build` regenerating it.
    expect(committed).toBe(serializeManifest(buildManifest()));
  });

  test('`--manifest` prints the same manifest without opening a database', () => {
    const result = Bun.spawnSync(
      [process.execPath, 'run', ENTRY_POINT, MANIFEST_FLAG],
      { env: { ...process.env, NOTACION_DB_PATH: '/nonexistent/notacion.db' } }
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toBe(readFileSync(MANIFEST_PATH, 'utf8'));
  });

  test('describes exactly the tools the server registers, with their hints', async () => {
    const temp = createTempDatabase();
    const database = openDatabase(temp.path);
    const server = createServer(database);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0.0.0' });
    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport)
      ]);
      const { tools } = await client.listTools();
      const manifest = buildManifest();

      expect(manifest.tools.map(tool => tool.name)).toEqual(
        tools.map(tool => tool.name)
      );
      for (const listed of tools) {
        const described = manifest.tools.find(
          tool => tool.name === listed.name
        );
        expect(described?.title).toBe(listed.title ?? '');
        expect(described?.description).toBe(listed.description ?? '');
        expect(described?.readOnly).toBe(
          listed.annotations?.readOnlyHint === true
        );
        expect(described?.destructive).toBe(
          listed.annotations?.destructiveHint === true
        );
        expect(described?.idempotent).toBe(
          listed.annotations?.idempotentHint === true
        );
        const properties = Object.keys(listed.inputSchema.properties ?? {});
        expect(described?.inputs.map(input => input.name)).toEqual(properties);
        expect(
          described?.inputs
            .filter(input => input.required)
            .map(input => input.name)
            .sort()
        ).toEqual([...(listed.inputSchema.required ?? [])].sort());
      }
    } finally {
      await client.close();
      database.close();
      temp.cleanup();
    }
  });

  test('labels optional, nullable and integer inputs', () => {
    const tools = new Map(buildManifest().tools.map(tool => [tool.name, tool]));
    const createNote = tools.get('create_note');
    expect(createNote?.inputs.find(input => input.name === 'groupId')).toEqual({
      name: 'groupId',
      type: 'string | null',
      required: false,
      description: 'Group id, or null/omitted for Ungrouped.'
    });
    expect(
      tools
        .get('update_note')
        ?.inputs.find(input => input.name === 'expectedVersion')
    ).toMatchObject({ type: 'integer', required: true });
    expect(tools.get('list_groups')?.inputs).toEqual([]);
    expect(tools.get('delete_note')?.destructive).toBe(true);
  });
});
