import type { Database } from 'bun:sqlite';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GroupRepository } from '../features/groups/group-repository';
import { NoteRepository } from '../features/notes/note-repository';
import { registerGroupTools } from './group-tools';
import { registerNoteTools } from './note-tools';

export const SERVER_NAME = 'notacion';
export const SERVER_VERSION = '0.1.0';

const SERVER_INSTRUCTIONS =
  'Tools for the notacion desktop notes app (local SQLite, shared with the running app). ' +
  'Notes are Markdown with a title and an optional group; `[[Note title]]` in content references ' +
  'another note (see get_backlinks and get_note_graph). Read before writing: update_note needs ' +
  'the `version` from get_note and fails with `conflict` if the note changed meanwhile. ' +
  'delete_note and delete_group are permanent. Errors carry a stable `code`: validation_failed, ' +
  'not_found, conflict, storage_error, internal_error.';

/** Builds the MCP server exposing only the declared note and group tools. */
export function createServer(database: Database): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS }
  );
  registerNoteTools(server, new NoteRepository(database));
  registerGroupTools(server, new GroupRepository(database));
  return server;
}
