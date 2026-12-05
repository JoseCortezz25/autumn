import { AppError } from '../../shared/app-error';
import { nowMillis } from '../../shared/clock';
import { MAX_GRAPH_DEPTH, MAX_SEARCH_RESULTS } from '../../shared/contract';
import type { GroupId } from '../groups/group-domain';
import { parseGroupId } from '../groups/group-domain';
import type { Backlink, Note, NoteId, NoteSummary } from './note-domain';
import type { NoteGraph } from './note-graph';
import { buildNoteGraph, neighborhood } from './note-graph';
import {
  appendText,
  parseMarkdownContent,
  parseNoteId,
  parseNoteTitle,
  parseNoteTitleOrDefault,
  parseSearchQuery
} from './note-domain';
import type { NoteListFilter, NoteRepository } from './note-repository';
import { buildSnippet } from './note-snippet';

export interface ListNotesInput {
  groupId?: string;
  isUngroupedOnly?: boolean;
}

export interface CreateNoteInput {
  title?: string;
  content?: string;
  groupId?: string | null;
  /** Existing note to create the page under; omitted or null is top-level. */
  parentId?: string | null;
}

export interface UpdateNoteInput {
  noteId: string;
  expectedVersion: number;
  title?: string;
  content?: string;
}

export interface SearchResult extends NoteSummary {
  /** Excerpt around the first content match; `null` when only the title matched. */
  snippet: string | null;
}

function noteNotFound(): AppError {
  return AppError.notFound('The note does not exist.');
}

function groupNotFound(): AppError {
  return AppError.notFound('The group does not exist.');
}

function parentNotFound(): AppError {
  return AppError.notFound('The parent note does not exist.');
}

function parseOptionalNoteId(raw: string | null | undefined): NoteId | null {
  return raw === undefined || raw === null ? null : parseNoteId(raw);
}

function parseOptionalGroupId(raw: string | null | undefined): GroupId | null {
  return raw === undefined || raw === null ? null : parseGroupId(raw);
}

function assertExpectedVersion(expectedVersion: number): void {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw AppError.validation('The expected version is not valid.');
  }
}

function toListFilter(
  repository: NoteRepository,
  input: ListNotesInput
): NoteListFilter {
  const isUngroupedOnly = input.isUngroupedOnly === true;
  if (input.groupId !== undefined && isUngroupedOnly) {
    throw AppError.validation(
      'Filter by a group or by ungrouped notes, not both.'
    );
  }
  if (isUngroupedOnly) {
    return { kind: 'ungrouped' };
  }
  if (input.groupId === undefined) {
    return { kind: 'all' };
  }
  const groupId = parseGroupId(input.groupId);
  if (!repository.groupExists(groupId)) {
    throw groupNotFound();
  }
  return { kind: 'group', groupId };
}

/** Summaries (no content), newest first. */
export function listNotes(
  repository: NoteRepository,
  input: ListNotesInput = {}
): NoteSummary[] {
  return repository.list(toListFilter(repository, input));
}

/** Same matching as the app's search; an empty query lists every note. */
export function searchNotes(
  repository: NoteRepository,
  query: string
): SearchResult[] {
  const parsed = parseSearchQuery(query);
  if (parsed === '') {
    return repository
      .list({ kind: 'all' })
      .map(summary => ({ ...summary, snippet: null }));
  }
  return repository
    .search(parsed, MAX_SEARCH_RESULTS)
    .map(({ summary, content }) => ({
      ...summary,
      snippet: buildSnippet(content, parsed)
    }));
}

export function getNote(repository: NoteRepository, noteId: string): Note {
  const note = repository.get(parseNoteId(noteId));
  if (note === null) {
    throw noteNotFound();
  }
  return note;
}

export function createNote(
  repository: NoteRepository,
  input: CreateNoteInput
): Note {
  const outcome = repository.create({
    title: parseNoteTitleOrDefault(input.title),
    content: parseMarkdownContent(input.content ?? ''),
    groupId: parseOptionalGroupId(input.groupId),
    parentId: parseOptionalNoteId(input.parentId),
    now: nowMillis()
  });
  switch (outcome.kind) {
    case 'created':
      return outcome.note;
    case 'group_not_found':
      throw groupNotFound();
    case 'parent_not_found':
      throw parentNotFound();
  }
}

/**
 * Reparents an ordinary page (`parentId: null` makes it top-level). Bumps
 * `version`. Database rows are refused: use move_row_to_database or unlink_row.
 */
export function moveNoteToParent(
  repository: NoteRepository,
  noteId: string,
  expectedVersion: number,
  parentId: string | null
): Note {
  const id = parseNoteId(noteId);
  assertExpectedVersion(expectedVersion);
  const outcome = repository.moveToParent(
    id,
    expectedVersion,
    parseOptionalNoteId(parentId),
    nowMillis()
  );
  switch (outcome.kind) {
    case 'moved':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw AppError.conflict(
        'The note was changed elsewhere. Reload it before saving again.'
      );
    case 'parent_not_found':
      throw parentNotFound();
    case 'is_database_row':
      throw AppError.validation(
        'A database row moves with move_row_to_database or unlink_row.'
      );
    case 'into_own_descendant':
      throw AppError.validation(
        'A note cannot be moved into itself or into one of its descendants.'
      );
  }
}

/** Partial update guarded by `expectedVersion`; bumps `version` on success. */
export function updateNote(
  repository: NoteRepository,
  input: UpdateNoteInput
): Note {
  const id = parseNoteId(input.noteId);
  const title = input.title === undefined ? null : parseNoteTitle(input.title);
  const content =
    input.content === undefined ? null : parseMarkdownContent(input.content);
  assertExpectedVersion(input.expectedVersion);
  if (title === null && content === null) {
    throw AppError.validation('Provide a new title, new content, or both.');
  }
  const outcome = repository.update(
    id,
    { title, content },
    input.expectedVersion,
    nowMillis()
  );
  switch (outcome.kind) {
    case 'updated':
      return outcome.note;
    case 'not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw AppError.conflict(
        `The note was changed elsewhere (current version is ${outcome.currentVersion}). ` +
          'Call get_note to reload it before updating again.'
      );
  }
}

/** Appends `text` on a new line, atomically, bumping `version`. */
export function appendToNote(
  repository: NoteRepository,
  noteId: string,
  text: string
): Note {
  const id = parseNoteId(noteId);
  const addition = parseMarkdownContent(text);
  if (addition === '') {
    throw AppError.validation('The text to append cannot be empty.');
  }
  const outcome = repository.append(
    id,
    current => parseMarkdownContent(appendText(current, addition)),
    nowMillis()
  );
  switch (outcome.kind) {
    case 'appended':
      return outcome.note;
    case 'not_found':
      throw noteNotFound();
  }
}

export function deleteNote(repository: NoteRepository, noteId: string): void {
  switch (repository.delete(parseNoteId(noteId), nowMillis())) {
    case 'deleted':
      return;
    case 'not_found':
      throw noteNotFound();
    case 'live_meeting':
      throw AppError.validation(
        'A meeting in this note is being recorded; stop it in the app first.'
      );
  }
}

/** `groupId: null` moves the note to Ungrouped. Does not bump `version`. */
export function moveNoteToGroup(
  repository: NoteRepository,
  noteId: string,
  groupId: string | null
): Note {
  const id = parseNoteId(noteId);
  const outcome = repository.moveToGroup(
    id,
    parseOptionalGroupId(groupId),
    nowMillis()
  );
  switch (outcome.kind) {
    case 'moved':
      return outcome.note;
    case 'note_not_found':
      throw noteNotFound();
    case 'group_not_found':
      throw groupNotFound();
  }
}

/**
 * Pins a note to the top of the app's sidebar (contract §3.2). Idempotent: an
 * already pinned note keeps its first `pinnedAt`. Metadata only: `version` and
 * `updatedAt` never change, so it never causes a `conflict`.
 */
export function pinNote(repository: NoteRepository, noteId: string): Note {
  const note = repository.setPin(parseNoteId(noteId), nowMillis());
  if (note === null) {
    throw noteNotFound();
  }
  return note;
}

/** Removes a note's pin (contract §3.2). Idempotent, metadata only. */
export function unpinNote(repository: NoteRepository, noteId: string): Note {
  const note = repository.setPin(parseNoteId(noteId), null);
  if (note === null) {
    throw noteNotFound();
  }
  return note;
}

/** Notes linking to `noteId`, newest updated first, with snippets. */
export function getBacklinks(
  repository: NoteRepository,
  noteId: string
): Backlink[] {
  const backlinks = repository.backlinks(parseNoteId(noteId));
  if (backlinks === null) {
    throw noteNotFound();
  }
  return backlinks;
}

export interface NoteGraphInput {
  /** Restrict to the neighbourhood of this note. */
  noteId?: string;
  /** Hops from `noteId` (1 to MAX_GRAPH_DEPTH, default 1). */
  depth?: number;
}

/** Whole graph, or the neighbourhood of one note (contract §9.5). */
export function getNoteGraph(
  repository: NoteRepository,
  input: NoteGraphInput = {}
): NoteGraph {
  if (input.noteId === undefined) {
    if (input.depth !== undefined) {
      throw AppError.validation('`depth` requires `noteId`.');
    }
    return buildNoteGraph(repository.graph());
  }
  const id = parseNoteId(input.noteId);
  const depth = input.depth ?? 1;
  if (!Number.isSafeInteger(depth) || depth < 1 || depth > MAX_GRAPH_DEPTH) {
    throw AppError.validation(
      `The depth must be an integer from 1 to ${MAX_GRAPH_DEPTH}.`
    );
  }
  if (repository.get(id) === null) {
    throw noteNotFound();
  }
  return neighborhood(buildNoteGraph(repository.graph()), id, depth);
}
