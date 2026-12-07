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
  moveNoteToParent,
  pinNote,
  searchNotes,
  unpinNote,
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
import { defineTool } from './tool-definition';
import type { ToolDefinition } from './tool-definition';

const IMAGE_REFERENCE_NOTE =
  'Note content is Markdown. Images stored in the app appear as `![alt](autumn-image://<image-id>)`; ' +
  'keep those references intact when rewriting content. Images cannot be uploaded through this server, ' +
  'and remote image URLs are not displayed by the app.';

const TIMESTAMP_NOTE = 'Timestamps are Unix epoch milliseconds.';

const COLOR_NOTE =
  'Inline colors: `==text==` highlights (yellow), `=={green}text==` picks a highlight color, and ' +
  '`=={red:text}text==` colors the text itself (no background). Colors: yellow, orange, red, ' +
  'pink, purple, blue, teal, green, gray. Keep these spans byte for byte when rewriting content.';

const LINK_NOTE =
  'Reference other notes with `[[Note title]]` or `[[Note title|shown text]]` (not inside code). ' +
  'Links match titles case-insensitively; when several notes share a title the oldest one wins. ' +
  'A link to a title that does not exist yet is allowed and resolves once that note is created. ' +
  'Use list_notes or search_notes to find exact titles.';

const PIN_NOTE =
  '`pinnedAt` is when the note was pinned to the top of the app sidebar (null when not pinned).';

const noteIdField = z
  .string()
  .describe(
    'Note id (UUID) as returned by list_notes, search_notes, or create_note.'
  );

export function noteToDto(note: Note): Record<string, unknown> {
  return {
    id: note.id,
    title: note.title,
    content: note.content,
    groupId: note.groupId,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    parentId: note.parentId,
    databaseId: note.databaseId,
    properties: note.properties,
    pinnedAt: note.pinnedAt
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
    updatedAt: note.updatedAt,
    parentId: note.parentId,
    databaseId: note.databaseId,
    pinnedAt: note.pinnedAt
  };
}

/** Every note tool, in the order the server registers them. */
export const NOTE_TOOLS: ReadonlyArray<ToolDefinition<NoteRepository>> = [
  defineTool({
    name: 'list_notes',
    title: 'List notes',
    description:
      'List note summaries (id, title, groupId, version, createdAt, updatedAt, parentId, databaseId, ' +
      'pinnedAt), newest updated first. ' +
      'Content is NOT included; call get_note for that. Optionally filter by `groupId` or set ' +
      '`ungrouped: true` for notes without a group (not both). ' +
      PIN_NOTE +
      ' ' +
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
    annotations: READ_ONLY,
    run: (repository: NoteRepository, { groupId, ungrouped }) => ({
      notes: listNotes(repository, {
        groupId,
        isUngroupedOnly: ungrouped
      }).map(noteToSummaryDto)
    })
  }),

  defineTool({
    name: 'get_note',
    title: 'Get note',
    description:
      'Read one note with its full Markdown content and its current `version`. ' +
      'Pass that `version` as `expectedVersion` to update_note. ' +
      PIN_NOTE +
      ' ' +
      IMAGE_REFERENCE_NOTE +
      ' ' +
      COLOR_NOTE +
      ' ' +
      TIMESTAMP_NOTE,
    inputSchema: { id: noteIdField },
    annotations: READ_ONLY,
    run: (repository: NoteRepository, { id }) => ({
      note: noteToDto(getNote(repository, id))
    })
  }),

  defineTool({
    name: 'search_notes',
    title: 'Search notes',
    description:
      'Find notes whose title or content contains `query` (case-insensitive for ASCII letters, ' +
      `literal match: % and _ are not wildcards). At most ${MAX_SEARCH_QUERY_CHARS} characters; ` +
      `returns up to ${MAX_SEARCH_RESULTS} summaries, newest updated first, each with a short ` +
      '`snippet` around the first content match (`null` when only the title matched). ' +
      'An empty query lists every note. Call get_note for full content. ' +
      PIN_NOTE,
    inputSchema: {
      query: z.string().describe('Text to look for in titles and content.')
    },
    annotations: READ_ONLY,
    run: (repository: NoteRepository, { query }) => ({
      results: searchNotes(repository, query)
    })
  }),

  defineTool({
    name: 'create_note',
    title: 'Create note',
    description:
      'Create a note and return it (version 1). `title` is optional (defaults to "Untitled"; ' +
      `trimmed, 1-${MAX_NOTE_TITLE_CHARS} characters, no line breaks). \`content\` is Markdown, ` +
      `at most ${MAX_NOTE_CONTENT_BYTES} UTF-8 bytes. \`groupId\` (from list_groups) files it in a ` +
      'group; omit it or pass null for Ungrouped. `parentId` (a note id) creates the note as a child ' +
      'page of that note; omit it or pass null for a top-level note. A child page gets a line ' +
      "`<!-- page: <id> -->` appended to its parent's content (the parent's `version` goes up by 1). " +
      'The new note is never a database row (use create_database_row for rows). ' +
      LINK_NOTE +
      ' ' +
      IMAGE_REFERENCE_NOTE +
      ' ' +
      COLOR_NOTE,
    inputSchema: {
      title: z.string().optional().describe('Note title.'),
      content: z.string().optional().describe('Markdown body.'),
      groupId: z
        .string()
        .nullable()
        .optional()
        .describe('Group id, or null/omitted for Ungrouped.'),
      parentId: z
        .string()
        .nullable()
        .optional()
        .describe(
          'Parent note id for a child page, or null/omitted for top-level.'
        )
    },
    annotations: ADDITIVE_WRITE,
    run: (
      repository: NoteRepository,
      { title, content, groupId, parentId }
    ) => ({
      note: noteToDto(
        createNote(repository, { title, content, groupId, parentId })
      )
    })
  }),

  defineTool({
    name: 'update_note',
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
      IMAGE_REFERENCE_NOTE +
      ' ' +
      COLOR_NOTE,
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
        .describe('New Markdown body; replaces the existing content entirely.')
    },
    annotations: OVERWRITING_WRITE,
    run: (
      repository: NoteRepository,
      { id, expectedVersion, title, content }
    ) => ({
      note: noteToSummaryDto(
        updateNote(repository, {
          noteId: id,
          expectedVersion,
          title,
          content
        })
      )
    })
  }),

  defineTool({
    name: 'append_to_note',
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
    annotations: ADDITIVE_WRITE,
    run: (repository: NoteRepository, { id, text }) => ({
      note: noteToSummaryDto(appendToNote(repository, id, text))
    })
  }),

  defineTool({
    name: 'move_note_to_group',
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
    annotations: IDEMPOTENT_WRITE,
    run: (repository: NoteRepository, { id, groupId }) => ({
      note: noteToSummaryDto(moveNoteToGroup(repository, id, groupId))
    })
  }),

  defineTool({
    name: 'move_note_to_parent',
    title: 'Move note to parent',
    description:
      'Make a page a child of another note (`parentId`) or top-level (`parentId: null`). Children move ' +
      'with their parent, and a note cannot move into itself or one of its descendants. Works for ' +
      'ordinary pages only: database rows move with move_row_to_database or unlink_row. ' +
      'Pass the `version` you last read as `expectedVersion`; the call bumps `version` by 1 and fails ' +
      "with `conflict` on a mismatch. The page's `<!-- page: <id> -->` line leaves the old parent's " +
      "content and is appended to the new parent's (each changed parent's `version` goes up by 1).",
    inputSchema: {
      id: noteIdField,
      expectedVersion: z
        .number()
        .int()
        .describe('The note `version` you last read.'),
      parentId: z
        .string()
        .nullable()
        .describe('New parent note id, or null to make the note top-level.')
    },
    annotations: IDEMPOTENT_WRITE,
    run: (repository: NoteRepository, { id, expectedVersion, parentId }) => ({
      note: noteToSummaryDto(
        moveNoteToParent(repository, id, expectedVersion, parentId)
      )
    })
  }),

  defineTool({
    name: 'pin_note',
    title: 'Pin note',
    description:
      'Pin a note to the top of the app sidebar (its Pinned section, oldest pin first). Pinning an ' +
      'already pinned note changes nothing and keeps its original `pinnedAt`. It is metadata only: ' +
      'the note `version` and `updatedAt` do not change, so it never conflicts with edits. Returns ' +
      'the note summary with `pinnedAt`.',
    inputSchema: { id: noteIdField },
    annotations: IDEMPOTENT_WRITE,
    run: (repository: NoteRepository, { id }) => ({
      note: noteToSummaryDto(pinNote(repository, id))
    })
  }),

  defineTool({
    name: 'unpin_note',
    title: 'Unpin note',
    description:
      'Remove a note from the Pinned section of the app sidebar (`pinnedAt` becomes null). ' +
      'Unpinning a note that is not pinned changes nothing. Metadata only: the note `version` and ' +
      '`updatedAt` do not change. Returns the note summary.',
    inputSchema: { id: noteIdField },
    annotations: IDEMPOTENT_WRITE,
    run: (repository: NoteRepository, { id }) => ({
      note: noteToSummaryDto(unpinNote(repository, id))
    })
  }),

  defineTool({
    name: 'get_backlinks',
    title: 'Get backlinks',
    description:
      'List the notes that reference a note through `[[its title]]` links, newest updated first. ' +
      'Each result has the source note summary, `linkCount`, and a short `snippet` of text around ' +
      'its first link. Links resolve by title (case-insensitive; the oldest note wins when titles ' +
      'repeat), so a note that shares its title with an older note has no backlinks.',
    inputSchema: { id: noteIdField },
    annotations: READ_ONLY,
    run: (repository: NoteRepository, { id }) => ({
      backlinks: getBacklinks(repository, id).map(backlink => ({
        note: noteToSummaryDto(backlink.note),
        snippet: backlink.snippet,
        linkCount: backlink.linkCount
      }))
    })
  }),

  defineTool({
    name: 'get_note_graph',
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
    annotations: READ_ONLY,
    run: (repository: NoteRepository, { noteId, depth }) => ({
      ...getNoteGraph(repository, { noteId, depth })
    })
  }),

  defineTool({
    name: 'delete_note',
    title: 'Delete note',
    description:
      'Permanently delete a note. This cannot be undone; confirm with the user before calling it ' +
      'unless they explicitly asked for the deletion. Its child pages (and their children) are ' +
      "deleted with it, and its `<!-- page: <id> -->` line is removed from its parent's content. " +
      'The meetings it (or a child page) hosts are deleted with it; the call is refused with ' +
      'validation_failed while one of them is being recorded. ' +
      'Images it referenced are kept but detached.',
    inputSchema: { id: noteIdField },
    annotations: DESTRUCTIVE_DELETE,
    run: (repository: NoteRepository, { id }) => {
      deleteNote(repository, id);
      return { deleted: true, id };
    }
  })
];
