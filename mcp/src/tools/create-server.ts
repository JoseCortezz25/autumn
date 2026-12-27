import type { Database } from 'bun:sqlite';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DatabaseRepository } from '../features/databases/database-repository';
import { GroupRepository } from '../features/groups/group-repository';
import { ImageRepository } from '../features/images/image-repository';
import { MeetingRepository } from '../features/meetings/meeting-repository';
import { NoteRepository } from '../features/notes/note-repository';
import { DATABASE_TOOLS } from './database-tools';
import { GROUP_TOOLS } from './group-tools';
import { IMAGE_TOOLS } from './image-tools';
import { MEETING_TOOLS } from './meeting-tools';
import { NOTE_TOOLS } from './note-tools';
import type { ToolMetadata } from './tool-definition';

export const SERVER_NAME = 'autumn';
export const SERVER_VERSION = '0.2.0';

/** Every declared tool in registration order (what `--manifest` describes). */
export const DECLARED_TOOLS: ReadonlyArray<ToolMetadata> = [
  ...NOTE_TOOLS,
  ...GROUP_TOOLS,
  ...DATABASE_TOOLS,
  ...MEETING_TOOLS,
  ...IMAGE_TOOLS
];

export const SERVER_INSTRUCTIONS =
  'Tools for the Autumn desktop notes app (local SQLite, shared with the running app). ' +
  'Discovery & orchestration: call get_note_tree first to see the workspace hierarchy (groups, ' +
  'root notes, nested child pages, hosted databases with row counts, and hosted meetings) without ' +
  'loading Markdown bodies. Use list_notes and search_notes with composable filters (`groupId`, ' +
  '`parentId`, `recursive`, `databaseId`, `kind`, `pinnedOnly`, `scope`, `matchMode`, `limit`, ' +
  '`offset`), list_databases (`hostNoteId`, `query`), list_database_rows (`includeContent: false`, ' +
  '`filters`, `query`, `applyViewSort`), list_meetings (`noteId`, `status`, `kind`, `query`), and ' +
  'get_note with `includeRelations: true` to navigate cleanly. ' +
  'Notes are Markdown with a title and an optional group; `[[Note title]]` in content references ' +
  'another note (see get_backlinks and get_note_graph). `==text==` highlights text (yellow) and ' +
  '`=={color}text==` picks a color: yellow, orange, red, pink, purple, blue, teal, green or ' +
  'gray. `=={color:text}text==` colors the text itself instead (no background; same color ' +
  'names); a span is either highlighted or colored, never both. `++text++` underlines text. ' +
  '`![alt|300](autumn-image://<image-id>)` shows an image 300px wide (height follows the ' +
  'aspect ratio); use list_images and get_image to inspect stored images. Blocks can sit side by ' +
  'side in 2 to 5 columns (Pandoc fenced divs, top ' +
  'level only, no nesting): a line `:::: columns`, then per column a line `::: column`, its ' +
  'Markdown blocks and a line `:::`, then a line `::::`; `::: {.column width="40%"}` sets a ' +
  'width (others share the rest). A line `<!-- table-widths: 160 auto 120 -->` right above a ' +
  'table (no blank line) sets its column widths in px, one token per column (`auto`: not ' +
  'fixed). A line `<!-- table-style: header-row=off header-column=on row-colors=2:blue ' +
  "column-colors=0:gray -->` there (either order with the widths line) sets the table's " +
  'header row (default on) and header column (default off) and tints rows and columns ' +
  '(0-based; row 0 is the header row; a row tint wins over a column tint; same color names ' +
  'as highlights). Keep both lines with their table. A line `<!-- page: <note-id> -->` alone ' +
  'shows a child page of the note as a block (its live title; a click opens it). The app keeps ' +
  'these lines in sync with the page tree: create_note with a `parentId` appends one to the ' +
  "parent's content, move_note_to_parent moves it from the old parent to the new one, and " +
  "delete_note removes it from the parent; each such change bumps the parent's `version`. " +
  'A fenced block ```autumn-database\\n<database-id>\\n``` shows a database hosted by the note ' +
  'inline as a table: create_database appends one to the host note by default (bumping the ' +
  "host's `version`), and delete_database removes it. Keep these fences intact when rewriting " +
  'content. ' +
  'A line `<!-- meeting: <meeting-id> -->` alone shows a meeting recorded in the app as a ' +
  'block (its recording controls, transcript and own notes); list_meetings and get_meeting read ' +
  'it. Keep these ' +
  'lines exactly as they are when rewriting content: this server cannot create meetings, ' +
  'removing a line does not delete its meeting, and deleting a note deletes the meetings it ' +
  'hosts (refused with validation_failed while one of them is being recorded). ' +
  'Read before writing: update_note and patch_note need ' +
  'the `version` from get_note and fail with `conflict` if the note changed meanwhile; prefer ' +
  'patch_note for targeted edits so embedded blocks and formatting stay intact. ' +
  'pin_note and unpin_note pin a note to the top of the app sidebar without changing its ' +
  '`version`. set_note_icon changes or clears a note icon and tint color without changing `version`. ' +
  'delete_note and delete_group are permanent. Errors carry a stable `code`: validation_failed, ' +
  'not_found, conflict, storage_error, internal_error.';

/** Builds the MCP server exposing only the declared tools. */
export function createServer(database: Database): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS }
  );
  const notes = new NoteRepository(database);
  for (const tool of NOTE_TOOLS) {
    tool.register(server, notes);
  }
  const groups = new GroupRepository(database);
  for (const tool of GROUP_TOOLS) {
    tool.register(server, groups);
  }
  const databaseContext = {
    notes,
    databases: new DatabaseRepository(database)
  };
  for (const tool of DATABASE_TOOLS) {
    tool.register(server, databaseContext);
  }
  const meetings = new MeetingRepository(database);
  for (const tool of MEETING_TOOLS) {
    tool.register(server, meetings);
  }
  const images = new ImageRepository(database);
  for (const tool of IMAGE_TOOLS) {
    tool.register(server, images);
  }
  return server;
}
