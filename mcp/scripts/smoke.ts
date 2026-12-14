/**
 * End-to-end check of the compiled sidecar: spawns the binary over stdio
 * against a temp database built from the Rust migrations and drives it with
 * the official MCP client.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildManifest } from '../src/tools/tool-manifest';
import { createTempDatabase } from '../test/test-database';
import { MANIFEST_PATH } from './manifest-path';

const BINARIES_DIRECTORY = resolve(import.meta.dir, '../../src-tauri/binaries');

/** Sidecars for other targets (cross builds) may sit next to the host one. */
function isHostBinary(file: string): boolean {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const os =
    process.platform === 'darwin'
      ? 'apple-darwin'
      : process.platform === 'win32'
        ? 'windows'
        : 'linux';
  return file.startsWith(`autumn-mcp-${arch}-`) && file.includes(os);
}

function findBinary(): string {
  const name = readdirSync(BINARIES_DIRECTORY).find(isHostBinary);
  if (name === undefined) {
    throw new Error('No sidecar binary found. Run `pnpm mcp:build` first.');
  }
  return resolve(BINARIES_DIRECTORY, name);
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Smoke check failed: ${message}`);
  }
  process.stdout.write(`ok - ${message}\n`);
}

function payload(result: CallToolResult): Record<string, unknown> {
  const [first] = result.content;
  if (first?.type !== 'text') {
    throw new Error('Expected a text result.');
  }
  return JSON.parse(first.text) as Record<string, unknown>;
}

async function main(): Promise<void> {
  if (!existsSync(BINARIES_DIRECTORY)) {
    throw new Error('No sidecar binary found. Run `pnpm mcp:build` first.');
  }
  const binary = findBinary();
  const manifest = Bun.spawnSync([binary, '--manifest']);
  assert(
    manifest.exitCode === 0 &&
      manifest.stdout.toString() === readFileSync(MANIFEST_PATH, 'utf8'),
    '--manifest prints the manifest embedded by the app'
  );
  const database = createTempDatabase();
  const client = new Client({ name: 'autumn-smoke', version: '0.0.0' });
  const transport = new StdioClientTransport({
    command: binary,
    env: { AUTUMN_DB_PATH: database.path },
    stderr: 'inherit'
  });
  try {
    await client.connect(transport);
    assert(
      client.getServerVersion()?.name === 'autumn',
      'initialize handshake with the autumn server'
    );

    const { tools } = await client.listTools();
    const declared = buildManifest().tools.map(tool => tool.name);
    assert(
      JSON.stringify(tools.map(tool => tool.name)) === JSON.stringify(declared),
      `tools/list returns the ${declared.length} declared tools`
    );

    const created = payload(
      (await client.callTool({
        name: 'create_note',
        arguments: { title: 'Smoke test', content: 'hello' }
      })) as CallToolResult
    ).note as { id: string; version: number };
    assert(created.version === 1, 'create_note returns version 1');

    const fetched = payload(
      (await client.callTool({
        name: 'get_note',
        arguments: { id: created.id }
      })) as CallToolResult
    ).note as { content: string };
    assert(fetched.content === 'hello', 'get_note returns the content');

    const updated = (await client.callTool({
      name: 'update_note',
      arguments: { id: created.id, expectedVersion: 1, content: 'v2' }
    })) as CallToolResult;
    assert(updated.isError !== true, 'update_note with current version');

    const stale = (await client.callTool({
      name: 'update_note',
      arguments: { id: created.id, expectedVersion: 1, content: 'stale' }
    })) as CallToolResult;
    const staleError = payload(stale).error as { code: string };
    assert(
      stale.isError === true && staleError.code === 'conflict',
      'update_note with a stale version fails with conflict'
    );

    const linked = payload(
      (await client.callTool({
        name: 'create_note',
        arguments: {
          title: 'Linked from smoke',
          content: 'This points to [[smoke test|the first note]].'
        }
      })) as CallToolResult
    ).note as { id: string };
    const backlinks = payload(
      (await client.callTool({
        name: 'get_backlinks',
        arguments: { id: created.id }
      })) as CallToolResult
    ).backlinks as { note: { id: string }; snippet: string }[];
    assert(
      backlinks.length === 1 &&
        backlinks[0]?.note.id === linked.id &&
        backlinks[0].snippet.includes('[[smoke test|the first note]]'),
      'get_backlinks returns the linking note with a snippet'
    );

    const graph = payload(
      (await client.callTool({
        name: 'get_note_graph',
        arguments: { noteId: created.id, depth: 1 }
      })) as CallToolResult
    ) as { nodes: unknown[]; edges: unknown[] };
    assert(
      graph.nodes.length === 2 && graph.edges.length === 1,
      'get_note_graph returns the local graph of the linked pair'
    );
  } finally {
    await client.close();
    database.cleanup();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exit(1);
});
