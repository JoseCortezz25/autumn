import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Note, NoteSummary } from '../features/notes/note-domain';
import type { NoteRepository } from '../features/notes/note-repository';
import {
  appendToNote,
  createNote,
  deleteNote,
  getBacklinks,
  getNote,
  getNoteGraph,
  listNotes,
  moveNoteToGroup,
  searchNotes,
  updateNote
} from '../features/notes/note-service';
import {
  MAX_GRAPH_DEPTH,
  MAX_NOTE_CONTENT_BYTES,
  MAX_NOTE_TITLE_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  MAX_SEARCH_RESULTS
} from '../shared/contract';
import {
  ADDITIVE_WRITE,
  DESTRUCTIVE_DELETE,
  IDEMPOTENT_WRITE,
  OVERWRITING_WRITE,
  READ_ONLY
} from './tool-annotations';
import { runTool } from './tool-result';

const IMAGE_REFERENCE_NOTE =
  'Note content is Markdown. Images stored in the app appear as `![alt](notacion-image://<image-id>)`; ' +
  'keep those references intact when rewriting content. Images cannot be uploaded through this server, ' +
  'and remote image URLs are not displayed by the app.';

const TIMESTAMP_NOTE = 'Timestamps are Unix epoch milliseconds.';

const LINK_NOTE =
  'Reference other notes with `[[Note title]]` or `[[Note title|shown text]]` (not inside code). ' +
  'Links match titles case-insensitively; when several notes share a title the oldest one wins. ' +
  'A link to a title that does not exist yet is allowed and resolves once that note is created. ' +
  'Use list_notes or search_notes to find exact titles.';

const noteIdField = z
  .string()
  .describe(
    'Note id (UUID) as returned by list_notes, search_notes, or create_note.'
  );

function noteToDto(note: Note): Record<string, unknown> {
  return {
    id: note.id,
    title: note.title,
    content: note.content,
    groupId: note.groupId,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  };
}

/** Everything but the content (used in write acknowledgements and lists). */
function noteToSummaryDto(note: Note | NoteSummary): Record<string, unknown> {
  return {
    id: note.id,
    title: note.title,
    groupId: note.groupId,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt
  };
}

export function registerNoteTools(
  server: McpServer,
  repository: NoteRepository
): void {
  server.registerTool(
    'list_notes',
    {
      title: 'List notes',
      description:
        'List note summaries (id, title, groupId, version, createdAt, updatedAt), newest updated first. ' +
        'Content is NOT included; call get_note for that. Optionally filter by `groupId` or set ' +
        '`ungrouped: true` for notes without a group (not both). ' +
        TIMESTAMP_NOTE,
      inputSchema: {
        groupId: z
          .string()
          .optional()
          .describe('Only notes in this group (id from list_groups).'),
        ungrouped: z
          .boolean()
          .optional()
          .describe('Only notes that are not in any group.')
      },
      annotations: READ_ONLY
    },
    ({ groupId, ungrouped }) =>
      runTool('list_notes', () => ({
        notes: listNotes(repository, {
          groupId,
          isUngroupedOnly: ungrouped
        }).map(noteToSummaryDto)
      }))
  );

  server.registerTool(
    'get_note',
    {
      title: 'Get note',
      description:
        'Read one note with its full Markdown content and its current `version`. ' +
        'Pass that `version` as `expectedVersion` to update_note. ' +
        IMAGE_REFERENCE_NOTE +
        ' ' +
        TIMESTAMP_NOTE,
      inputSchema: { id: noteIdField },
      annotations: READ_ONLY
    },
    ({ id }) =>
      runTool('get_note', () => ({ note: noteToDto(getNote(repository, id)) }))
  );

  server.registerTool(
    'search_notes',
    {
      title: 'Search notes',
      description:
        'Find notes whose title or content contains `query` (case-insensitive for ASCII letters, ' +
        `literal match: % and _ are not wildcards). At most ${MAX_SEARCH_QUERY_CHARS} characters; ` +
        `returns up to ${MAX_SEARCH_RESULTS} summaries, newest updated first, each with a short ` +
        '`snippet` around the first content match (`null` when only the title matched). ' +
        'An empty query lists every note. Call get_note for full content.',
      inputSchema: {
        query: z.string().describe('Text to look for in titles and content.')
      },
      annotations: READ_ONLY
    },
    ({ query }) =>
      runTool('search_notes', () => ({
        results: searchNotes(repository, query)
      }))
  );

  server.registerTool(
    'create_note',
    {
      title: 'Create note',
      description:
        'Create a note and return it (version 1). `title` is optional (defaults to "Untitled"; ' +
        `trimmed, 1-${MAX_NOTE_TITLE_CHARS} characters, no line breaks). \`content\` is Markdown, ` +
        `at most ${MAX_NOTE_CONTENT_BYTES} UTF-8 bytes. \`groupId\` (from list_groups) files it in a ` +
        'group; omit it or pass null for Ungrouped. ' +
        LINK_NOTE +
        ' ' +
        IMAGE_REFERENCE_NOTE,
      inputSchema: {
        title: z.string().optional().describe('Note title.'),
        content: z.string().optional().describe('Markdown body.'),
        groupId: z
          .string()
          .nullable()
          .optional()
          .describe('Group id, or null/omitted for Ungrouped.')
      },
      annotations: ADDITIVE_WRITE
    },
    ({ title, content, groupId }) =>
      runTool('create_note', () => ({
        note: noteToDto(createNote(repository, { title, content, groupId }))
      }))
  );

  server.registerTool(
    'update_note',
    {
      title: 'Update note',
      description:
        'Replace the title and/or the whole content of a note. `expectedVersion` is REQUIRED: pass ' +
        'the `version` you last read (get_note). If the note changed since then (for example the user ' +
        'edited it in the app) the call fails with error code `conflict` and nothing is written; call ' +
        'get_note again, merge, and retry. On success `version` increases by 1. Omitted fields keep ' +
        'their current value. To add text at the end, prefer append_to_note. Renaming a note also ' +
        'rewrites `[[Old title]]` links in other notes to the new title (those notes get a new ' +
        '`version`). ' +
        LINK_NOTE +
        ' ' +
        IMAGE_REFERENCE_NOTE,
      inputSchema: {
        id: noteIdField,
        expectedVersion: z
          .number()
          .int()
          .describe('The note `version` you last read.'),
        title: z.string().optional().describe('New title (cannot be blank).'),
        content: z
          .string()
          .optional()
          .describe(
            'New Markdown body; replaces the existing content entirely.'
          )
      },
      annotations: OVERWRITING_WRITE
    },
    ({ id, expectedVersion, title, content }) =>
      runTool('update_note', () => ({
        note: noteToSummaryDto(
          updateNote(repository, {
            noteId: id,
            expectedVersion,
            title,
            content
          })
        )
      }))
  );

  server.registerTool(
    'append_to_note',
    {
      title: 'Append to note',
      description:
        'Append Markdown `text` to the end of a note (on a new line) without needing its version. ' +
        'The read and the write happen in one transaction, so concurrent edits are never lost. ' +
        `Bumps \`version\`. Fails with \`validation_failed\` if the result would exceed ${MAX_NOTE_CONTENT_BYTES} bytes. ` +
        LINK_NOTE,
      inputSchema: {
        id: noteIdField,
        text: z.string().describe('Markdown text to append (not empty).')
      },
      annotations: ADDITIVE_WRITE
    },
    ({ id, text }) =>
      runTool('append_to_note', () => ({
        note: noteToSummaryDto(appendToNote(repository, id, text))
      }))
  );

  server.registerTool(
    'move_note_to_group',
    {
      title: 'Move note to group',
      description:
        'Move a note into a group (`groupId` from list_groups) or to Ungrouped (`groupId: null`). ' +
        'Does not change the note `version`, so it never conflicts with content edits.',
      inputSchema: {
        id: noteIdField,
        groupId: z
          .string()
          .nullable()
          .describe('Target group id, or null for Ungrouped.')
      },
      annotations: IDEMPOTENT_WRITE
    },
    ({ id, groupId }) =>
      runTool('move_note_to_group', () => ({
        note: noteToSummaryDto(moveNoteToGroup(repository, id, groupId))
      }))
  );

  server.registerTool(
    'get_backlinks',
    {
      title: 'Get backlinks',
      description:
        'List the notes that reference a note through `[[its title]]` links, newest updated first. ' +
        'Each result has the source note summary, `linkCount`, and a short `snippet` of text around ' +
        'its first link. Links resolve by title (case-insensitive; the oldest note wins when titles ' +
        'repeat), so a note that shares its title with an older note has no backlinks.',
      inputSchema: { id: noteIdField },
      annotations: READ_ONLY
    },
    ({ id }) =>
      runTool('get_backlinks', () => ({
        backlinks: getBacklinks(repository, id).map(backlink => ({
          note: noteToSummaryDto(backlink.note),
          snippet: backlink.snippet,
          linkCount: backlink.linkCount
        }))
      }))
  );

  server.registerTool(
    'get_note_graph',
    {
      title: 'Get note graph',
      description:
        'The knowledge graph built from `[[title]]` links: `nodes` (notes, plus `ghost` nodes for ' +
        'links to titles that do not exist yet, id `ghost:<lowercase title>`) with `degree`, and ' +
        'undirected deduplicated `edges`. Pass `noteId` (and optionally `depth`, 1-' +
        `${MAX_GRAPH_DEPTH}, default 1) to get only that note and its neighbours.`,
      inputSchema: {
        noteId: z
          .string()
          .optional()
          .describe('Center the graph on this note (UUID).'),
        depth: z
          .number()
          .int()
          .optional()
          .describe('Hops from noteId to include (requires noteId).')
      },
      annotations: READ_ONLY
    },
    ({ noteId, depth }) =>
      runTool('get_note_graph', () => ({
        ...getNoteGraph(repository, { noteId, depth })
      }))
  );

  server.registerTool(
    'delete_note',
    {
      title: 'Delete note',
      description:
        'Permanently delete a note. This cannot be undone; confirm with the user before calling it ' +
        'unless they explicitly asked for the deletion. Images it referenced are kept but detached.',
      inputSchema: { id: noteIdField },
      annotations: DESTRUCTIVE_DELETE
    },
    ({ id }) =>
      runTool('delete_note', () => {
        deleteNote(repository, id);
        return { deleted: true, id };
      })
  );
}
