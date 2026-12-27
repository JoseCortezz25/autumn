import { AppError } from '../../shared/app-error';
import { nowMillis } from '../../shared/clock';
import {
  MAX_GRAPH_DEPTH,
  MAX_NOTE_CONTENT_BYTES,
  MAX_SEARCH_RESULTS
} from '../../shared/contract';
import { parseDatabaseId } from '../databases/database-domain';
import type { GroupId } from '../groups/group-domain';
import { parseGroupId } from '../groups/group-domain';
import type {
  Backlink,
  Note,
  NoteId,
  NoteKind,
  NoteRelations,
  NoteSortDirection,
  NoteSortField,
  NoteSummary,
  NoteTreeNode,
  SearchMatchMode,
  SearchScope
} from './note-domain';
import type { NoteGraph } from './note-graph';
import { buildNoteGraph, neighborhood } from './note-graph';
import {
  appendText,
  parseMarkdownContent,
  parseNoteIcon,
  parseNoteIconColor,
  parseNoteId,
  parseNoteTitle,
  parseNoteTitleOrDefault,
  parseSearchQuery,
  randomNoteIcon
} from './note-domain';
import type {
  NoteListPage,
  NoteListQuery,
  NoteRepository,
  NoteTreeGroup
} from './note-repository';
import { buildSnippet, foldForSearch } from './note-snippet';

export interface ListNotesInput {
  groupId?: string;
  isUngroupedOnly?: boolean;
  parentId?: string | null;
  recursive?: boolean;
  databaseId?: string;
  kind?: NoteKind;
  pinnedOnly?: boolean;
  sortBy?: NoteSortField;
  sortDirection?: NoteSortDirection;
  limit?: number;
  offset?: number;
}

export interface SearchNotesInput extends ListNotesInput {
  query: string;
  scope?: SearchScope;
  matchMode?: SearchMatchMode;
}

export interface SearchNotesPage {
  results: SearchResult[];
  total: number;
  hasMore: boolean;
}

export interface GetNoteTreeInput {
  rootNoteId?: string;
  groupId?: string;
  isUngroupedOnly?: boolean;
  maxDepth?: number;
  includeDatabaseRows?: boolean;
  includeMeetings?: boolean;
}

export interface NoteTreeResult {
  groups?: NoteTreeGroup[];
  nodes: NoteTreeNode[];
}

export interface PatchNoteInput {
  noteId: string;
  expectedVersion: number;
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

export interface PatchNoteResult {
  note: Note;
  replacements: number;
}

export interface CreateNoteInput {
  title?: string;
  content?: string;
  groupId?: string | null;
  /** Existing note to create the page under; omitted or null is top-level. */
  parentId?: string | null;
  /** Explicit icon slug; omitted assigns a random icon (contract §3.3). */
  icon?: string | null;
  /** Explicit icon tint color; omitted assigns a random vibrant color with a random icon. */
  iconColor?: string | null;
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

function parseLimit(raw: number | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Number.isSafeInteger(raw) || raw < 1 || raw > MAX_SEARCH_RESULTS) {
    throw AppError.validation(
      `The limit must be an integer from 1 to ${MAX_SEARCH_RESULTS}.`
    );
  }
  return raw;
}

function parseOffset(raw: number | undefined): number {
  if (raw === undefined) {
    return 0;
  }
  if (!Number.isSafeInteger(raw) || raw < 0) {
    throw AppError.validation('The offset must be a non-negative integer.');
  }
  return raw;
}

function toNoteListQuery(
  repository: NoteRepository,
  input: ListNotesInput
): NoteListQuery {
  const isUngroupedOnly = input.isUngroupedOnly === true;
  if (input.groupId !== undefined && isUngroupedOnly) {
    throw AppError.validation(
      'Filter by a group or by ungrouped notes, not both.'
    );
  }
  let groupId: GroupId | undefined;
  if (input.groupId !== undefined) {
    groupId = parseGroupId(input.groupId);
    if (!repository.groupExists(groupId)) {
      throw groupNotFound();
    }
  }
  let parentId: NoteId | null | undefined;
  if (input.parentId === null) {
    parentId = null;
  } else if (input.parentId !== undefined) {
    parentId = parseNoteId(input.parentId);
    if (!repository.noteExists(parentId)) {
      throw parentNotFound();
    }
  }
  let databaseId: ReturnType<typeof parseDatabaseId> | undefined;
  if (input.databaseId !== undefined) {
    databaseId = parseDatabaseId(input.databaseId);
    if (!repository.databaseExists(databaseId)) {
      throw AppError.notFound('The database does not exist.');
    }
  }
  return {
    groupId,
    isUngroupedOnly,
    parentId,
    recursive: input.recursive === true,
    databaseId,
    kind: input.kind,
    pinnedOnly: input.pinnedOnly === true,
    sortBy: input.sortBy,
    sortDirection: input.sortDirection,
    limit: parseLimit(input.limit),
    offset: parseOffset(input.offset)
  };
}

/** Summaries (no content), newest first by default, with optional filters and pagination. */
export function listNotesPage(
  repository: NoteRepository,
  input: ListNotesInput = {}
): NoteListPage {
  return repository.listFiltered(toNoteListQuery(repository, input));
}

/** Summaries (no content), newest first. */
export function listNotes(
  repository: NoteRepository,
  input: ListNotesInput = {}
): NoteSummary[] {
  return listNotesPage(repository, input).notes;
}

function propertiesSearchText(properties: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const value of Object.values(properties)) {
    if (typeof value === 'string') {
      parts.push(value);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      parts.push(String(value));
    }
  }
  return parts.join(' ');
}

function matchesText(
  foldedHaystack: string,
  foldedQuery: string,
  tokens: readonly string[],
  matchMode: SearchMatchMode
): boolean {
  if (foldedQuery === '') {
    return true;
  }
  if (matchMode === 'exact' || tokens.length <= 1) {
    return foldedHaystack.includes(foldedQuery);
  }
  return tokens.every(token => foldedHaystack.includes(token));
}

function toSummaryFromNote(note: Note): NoteSummary {
  return {
    id: note.id,
    title: note.title,
    groupId: note.groupId,
    version: note.version,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    parentId: note.parentId,
    databaseId: note.databaseId,
    pinnedAt: note.pinnedAt,
    icon: note.icon,
    iconColor: note.iconColor
  };
}

/** Filtered, ranked, Unicode-friendly search across title, content and row properties. */
export function searchNotesPage(
  repository: NoteRepository,
  input: SearchNotesInput
): SearchNotesPage {
  const parsed = parseSearchQuery(input.query);
  const scope: SearchScope = input.scope ?? 'all';
  const matchMode: SearchMatchMode = input.matchMode ?? 'tokens';
  const limit = parseLimit(input.limit) ?? MAX_SEARCH_RESULTS;
  const offset = parseOffset(input.offset);
  const filterQuery = toNoteListQuery(repository, {
    ...input,
    limit: undefined,
    offset: undefined
  });

  if (parsed === '') {
    const page = repository.listFiltered({
      ...filterQuery,
      limit: input.limit !== undefined ? limit : undefined,
      offset
    });
    return {
      results: page.notes.map(summary => ({ ...summary, snippet: null })),
      total: page.total,
      hasMore: page.hasMore
    };
  }

  const foldedQuery = foldForSearch(parsed);
  const tokens =
    matchMode === 'tokens'
      ? foldedQuery.split(/\s+/).filter(token => token.length > 0)
      : [foldedQuery];

  const candidates = repository.listFullFiltered(filterQuery);
  const scored: { rank: number; result: SearchResult }[] = [];

  for (const note of candidates) {
    const foldedTitle = foldForSearch(note.title);
    const foldedContent =
      scope === 'all' || scope === 'content' ? foldForSearch(note.content) : '';
    const foldedProps =
      scope === 'all' || scope === 'properties'
        ? foldForSearch(propertiesSearchText(note.properties))
        : '';

    const titleHit =
      (scope === 'all' || scope === 'title') &&
      matchesText(foldedTitle, foldedQuery, tokens, matchMode);
    const contentHit =
      (scope === 'all' || scope === 'content') &&
      matchesText(foldedContent, foldedQuery, tokens, matchMode);
    const propsHit =
      (scope === 'all' || scope === 'properties') &&
      foldedProps !== '' &&
      matchesText(foldedProps, foldedQuery, tokens, matchMode);
    // In `all` + `tokens` mode, allow tokens split across title + content + properties.
    const combinedHit =
      scope === 'all' &&
      matchMode === 'tokens' &&
      tokens.length > 1 &&
      !titleHit &&
      !contentHit &&
      !propsHit &&
      matchesText(
        `${foldedTitle} ${foldedContent} ${foldedProps}`,
        foldedQuery,
        tokens,
        'tokens'
      );

    if (!titleHit && !contentHit && !propsHit && !combinedHit) {
      continue;
    }

    let rank = 3;
    if (titleHit) {
      if (foldedTitle === foldedQuery) {
        rank = 0;
      } else if (foldedTitle.startsWith(foldedQuery)) {
        rank = 1;
      } else {
        rank = 2;
      }
    }

    const snippet =
      scope === 'title'
        ? null
        : buildSnippet(
            note.content,
            parsed,
            matchMode === 'tokens' ? tokens : undefined
          );
    scored.push({
      rank,
      result: { ...toSummaryFromNote(note), snippet }
    });
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) {
      return a.rank - b.rank;
    }
    if (a.result.updatedAt !== b.result.updatedAt) {
      return b.result.updatedAt - a.result.updatedAt;
    }
    return a.result.id.localeCompare(b.result.id);
  });

  const total = scored.length;
  const slice = scored.slice(offset, offset + limit).map(entry => entry.result);
  return {
    results: slice,
    total,
    hasMore: offset + slice.length < total
  };
}

/** Same matching as the app's search; an empty query lists every note. */
export function searchNotes(
  repository: NoteRepository,
  query: string
): SearchResult[] {
  return searchNotesPage(repository, { query }).results;
}

export function getNote(repository: NoteRepository, noteId: string): Note {
  const note = repository.get(parseNoteId(noteId));
  if (note === null) {
    throw noteNotFound();
  }
  return note;
}

export function getNoteRelations(
  repository: NoteRepository,
  noteId: string
): NoteRelations {
  const relations = repository.getRelations(parseNoteId(noteId));
  if (relations === null) {
    throw noteNotFound();
  }
  return relations;
}

const DEFAULT_TREE_MAX_DEPTH = 10;
const MAX_TREE_DEPTH = 20;

export function getNoteTree(
  repository: NoteRepository,
  input: GetNoteTreeInput = {}
): NoteTreeResult {
  const isUngroupedOnly = input.isUngroupedOnly === true;
  if (input.groupId !== undefined && isUngroupedOnly) {
    throw AppError.validation(
      'Filter by a group or by ungrouped notes, not both.'
    );
  }
  const maxDepth = input.maxDepth ?? DEFAULT_TREE_MAX_DEPTH;
  if (
    !Number.isSafeInteger(maxDepth) ||
    maxDepth < 1 ||
    maxDepth > MAX_TREE_DEPTH
  ) {
    throw AppError.validation(
      `The maxDepth must be an integer from 1 to ${MAX_TREE_DEPTH}.`
    );
  }
  const rootId =
    input.rootNoteId !== undefined ? parseNoteId(input.rootNoteId) : null;
  const groupId =
    input.groupId !== undefined ? parseGroupId(input.groupId) : null;
  if (groupId !== null && !repository.groupExists(groupId)) {
    throw groupNotFound();
  }
  const includeDatabaseRows = input.includeDatabaseRows === true;
  const includeMeetings = input.includeMeetings !== false;

  const raw = repository.getTreeData();
  const byId = new Map<string, NoteSummary>();
  const childrenByParent = new Map<string, NoteSummary[]>();
  for (const note of raw.notes) {
    byId.set(note.id, note);
    if (!includeDatabaseRows && note.databaseId !== null) {
      continue;
    }
    if (note.parentId !== null) {
      const list = childrenByParent.get(note.parentId) ?? [];
      list.push(note);
      childrenByParent.set(note.parentId, list);
    }
  }

  const buildNode = (summary: NoteSummary, depth: number): NoteTreeNode => {
    const directChildren = childrenByParent.get(summary.id) ?? [];
    return {
      id: summary.id,
      title: summary.title,
      groupId: summary.groupId,
      parentId: summary.parentId,
      databaseId: summary.databaseId,
      pinnedAt: summary.pinnedAt,
      icon: summary.icon,
      iconColor: summary.iconColor,
      childCount: directChildren.length,
      databases: raw.databasesByHost.get(summary.id) ?? [],
      meetings: includeMeetings
        ? (raw.meetingsByHost.get(summary.id) ?? [])
        : [],
      children:
        depth < maxDepth
          ? directChildren.map(child => buildNode(child, depth + 1))
          : []
    };
  };

  if (rootId !== null) {
    const root = byId.get(rootId);
    if (root === undefined) {
      throw noteNotFound();
    }
    return { nodes: [buildNode(root, 0)] };
  }

  const roots = raw.notes.filter(note => {
    if (note.parentId !== null) {
      return false;
    }
    if (!includeDatabaseRows && note.databaseId !== null) {
      return false;
    }
    if (groupId !== null) {
      return note.groupId === groupId;
    }
    if (isUngroupedOnly) {
      return note.groupId === null;
    }
    return true;
  });

  return {
    groups: raw.groups,
    nodes: roots.map(root => buildNode(root, 0))
  };
}

/** Targeted text replacement in one transaction guarded by `expectedVersion`. */
export function patchNote(
  repository: NoteRepository,
  input: PatchNoteInput
): PatchNoteResult {
  const id = parseNoteId(input.noteId);
  assertExpectedVersion(input.expectedVersion);
  const oldText = parseMarkdownContent(input.oldText);
  if (oldText === '') {
    throw AppError.validation('`oldText` cannot be empty.');
  }
  const newText = parseMarkdownContent(input.newText);
  const outcome = repository.patch(
    id,
    input.expectedVersion,
    oldText,
    newText,
    input.replaceAll === true,
    nowMillis()
  );
  switch (outcome.kind) {
    case 'patched':
      return { note: outcome.note, replacements: outcome.replacements };
    case 'not_found':
      throw noteNotFound();
    case 'version_mismatch':
      throw AppError.conflict(
        `The note was changed elsewhere (current version is ${outcome.currentVersion}). ` +
          'Call get_note to reload it before patching again.'
      );
    case 'old_text_not_found':
      throw AppError.validation('`oldText` was not found in the note content.');
    case 'old_text_ambiguous':
      throw AppError.validation(
        `\`oldText\` matched ${outcome.count} times. Pass more surrounding context or set \`replaceAll: true\`.`
      );
    case 'content_too_large':
      throw AppError.validation(
        `The note content cannot exceed ${MAX_NOTE_CONTENT_BYTES} bytes.`
      );
  }
}

export function createNote(
  repository: NoteRepository,
  input: CreateNoteInput
): Note {
  const explicitColor =
    input.iconColor === undefined || input.iconColor === null
      ? null
      : parseNoteIconColor(input.iconColor);
  let icon;
  let iconColor;
  if (input.icon === undefined) {
    const generated = randomNoteIcon();
    icon = generated.icon;
    iconColor = explicitColor ?? generated.iconColor;
  } else if (input.icon === null) {
    icon = null;
    iconColor = explicitColor;
  } else {
    icon = parseNoteIcon(input.icon);
    iconColor = explicitColor;
  }
  const outcome = repository.create({
    title: parseNoteTitleOrDefault(input.title),
    content: parseMarkdownContent(input.content ?? ''),
    groupId: parseOptionalGroupId(input.groupId),
    parentId: parseOptionalNoteId(input.parentId),
    icon,
    iconColor,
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

/** Updates or clears a note's icon and color (contract §3.3). Metadata only. */
export function setNoteIcon(
  repository: NoteRepository,
  noteId: string,
  icon: string | null,
  iconColor: string | null
): Note {
  const parsedIcon = icon === null ? null : parseNoteIcon(icon);
  const parsedColor = iconColor === null ? null : parseNoteIconColor(iconColor);
  const note = repository.setIcon(parseNoteId(noteId), parsedIcon, parsedColor);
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
  /** Include parent-child and database host-row edges alongside wikilinks. */
  includeHierarchy?: boolean;
}

/** Whole graph, or the neighbourhood of one note (contract §9.5). */
export function getNoteGraph(
  repository: NoteRepository,
  input: NoteGraphInput = {}
): NoteGraph {
  const includeHierarchy = input.includeHierarchy === true;
  if (input.noteId === undefined) {
    if (input.depth !== undefined) {
      throw AppError.validation('`depth` requires `noteId`.');
    }
    return buildNoteGraph(repository.graph(), includeHierarchy);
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
  return neighborhood(
    buildNoteGraph(repository.graph(), includeHierarchy),
    id,
    depth
  );
}
