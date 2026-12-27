import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/app-error';
import { MAX_NOTE_CONTENT_BYTES } from '../../shared/contract';
import { utf8ByteLength } from '../../shared/text-rules';
import type { DatabaseId } from '../databases/database-domain';
import type { GroupId } from '../groups/group-domain';
import type {
  Backlink,
  MarkdownContent,
  Note,
  NoteGraphData,
  NoteGraphLink,
  NoteIcon,
  NoteIconColor,
  NoteId,
  NoteKind,
  NoteRef,
  NoteRelationDatabase,
  NoteRelationMeeting,
  NoteRelations,
  NoteSortDirection,
  NoteSortField,
  NoteSummary,
  NoteTitle,
  SearchQuery
} from './note-domain';
import { toLikePattern } from './note-domain';
import {
  extractLinks,
  indexedLinks,
  isLinkableTitle,
  normalizeLinkKey,
  rewriteLinks,
  snippetAround
} from './note-links';
import { appendPageMarker, removePageMarkers } from './page-markers';

/** Persistence rows; never leave this module. */
export interface NoteRow {
  id: string;
  title: string;
  content: string;
  group_id: string | null;
  version: number;
  created_at: number;
  updated_at: number;
  parent_id: string | null;
  database_id: string | null;
  properties: string;
  pinned_at: number | null;
  icon: string | null;
  icon_color: string | null;
}

type NoteSummaryRow = Omit<NoteRow, 'content' | 'properties'>;

interface BacklinkRow extends Omit<NoteRow, 'properties'> {
  link_count: number;
}

interface GraphLinkRow {
  source_note_id: string;
  target_key: string;
  target_title: string;
  target_id: string | null;
}

export interface NoteTitleEntry {
  id: NoteId;
  title: string;
  createdAt: number;
  icon: string | null;
  iconColor: string | null;
}

export const NOTE_COLUMNS =
  'id, title, content, group_id, version, created_at, updated_at, parent_id, database_id, properties, pinned_at, icon, icon_color';
const SUMMARY_COLUMNS =
  'id, title, group_id, version, created_at, updated_at, parent_id, database_id, pinned_at, icon, icon_color';
const LIST_ORDER = 'ORDER BY updated_at DESC, id ASC';

export type DeleteNoteOutcome = 'deleted' | 'not_found' | 'live_meeting';

export type NoteListFilter =
  { kind: 'all' } | { kind: 'ungrouped' } | { kind: 'group'; groupId: GroupId };

export interface NoteListQuery {
  groupId?: GroupId;
  isUngroupedOnly?: boolean;
  /** `null` = top-level (`parent_id IS NULL`); UUID = children of that note; `undefined` = any. */
  parentId?: NoteId | null;
  /** When `parentId` or `groupId` is set, include all descendants recursively. */
  recursive?: boolean;
  databaseId?: DatabaseId;
  kind?: NoteKind;
  pinnedOnly?: boolean;
  sortBy?: NoteSortField;
  sortDirection?: NoteSortDirection;
  limit?: number;
  offset?: number;
}

export interface NoteListPage {
  notes: NoteSummary[];
  total: number;
  hasMore: boolean;
}

export interface NoteTreeGroup {
  id: GroupId;
  name: string;
  position: number;
}

export interface NoteTreeRawData {
  groups: NoteTreeGroup[];
  notes: NoteSummary[];
  databasesByHost: Map<string, NoteRelationDatabase[]>;
  meetingsByHost: Map<string, NoteRelationMeeting[]>;
}

export type PatchNoteOutcome =
  | { kind: 'patched'; note: Note; replacements: number }
  | { kind: 'not_found' }
  | { kind: 'version_mismatch'; currentVersion: number }
  | { kind: 'old_text_not_found' }
  | { kind: 'old_text_ambiguous'; count: number }
  | { kind: 'content_too_large' };

export interface NewNote {
  title: NoteTitle;
  content: MarkdownContent;
  groupId: GroupId | null;
  /** Host of the new ordinary page; `null` for a top-level note. */
  parentId: NoteId | null;
  icon: NoteIcon | null;
  iconColor: NoteIconColor | null;
  now: number;
}

/** Title/content to write; `null` keeps the stored value. */
export interface NoteChanges {
  title: NoteTitle | null;
  content: MarkdownContent | null;
}

/** Turns the stored content into the new content (validated by the caller). */
export type ContentTransform = (current: string) => MarkdownContent;

export interface SearchMatch {
  summary: NoteSummary;
  content: string;
}

export type CreateNoteOutcome =
  | { kind: 'created'; note: Note }
  | { kind: 'group_not_found' }
  | { kind: 'parent_not_found' };

export type MoveNoteToParentOutcome =
  | { kind: 'moved'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'version_mismatch' }
  | { kind: 'parent_not_found' }
  | { kind: 'is_database_row' }
  | { kind: 'into_own_descendant' };

export type UpdateNoteOutcome =
  | { kind: 'updated'; note: Note }
  | { kind: 'not_found' }
  | { kind: 'version_mismatch'; currentVersion: number };

export type AppendNoteOutcome =
  { kind: 'appended'; note: Note } | { kind: 'not_found' };

export type MoveNoteOutcome =
  | { kind: 'moved'; note: Note }
  | { kind: 'note_not_found' }
  | { kind: 'group_not_found' };

/** Stored `properties` must be a JSON object; anything else is corruption. */
function parseProperties(raw: string): Record<string, unknown> {
  const value: unknown = JSON.parse(raw);
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  throw AppError.storage('A stored note has invalid properties.');
}

export function toNote(row: NoteRow): Note {
  return {
    id: row.id as NoteId,
    title: row.title,
    content: row.content,
    groupId: row.group_id as GroupId | null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    parentId: row.parent_id as NoteId | null,
    databaseId: row.database_id as DatabaseId | null,
    properties: parseProperties(row.properties),
    pinnedAt: row.pinned_at,
    icon: row.icon,
    iconColor: row.icon_color
  };
}

/**
 * True when `candidate` is `ancestor` itself or lies below it in the hierarchy.
 * Mirrors `is_self_or_descendant` in the Rust core.
 */
export function isSelfOrDescendant(
  database: Database,
  candidate: string,
  ancestor: string
): boolean {
  const found = database
    .query<{ found: number }, [string, string]>(
      'WITH RECURSIVE chain(id) AS ( ' +
        'SELECT ?1 ' +
        'UNION ' +
        'SELECT n.parent_id FROM notes n JOIN chain c ON n.id = c.id ' +
        'WHERE n.parent_id IS NOT NULL ' +
        ') SELECT 1 AS found FROM chain WHERE id = ?2 LIMIT 1'
    )
    .get(candidate, ancestor);
  return found !== null;
}

function toSummary(row: NoteSummaryRow): NoteSummary {
  return {
    id: row.id as NoteId,
    title: row.title,
    groupId: row.group_id as GroupId | null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    parentId: row.parent_id as NoteId | null,
    databaseId: row.database_id as DatabaseId | null,
    pinnedAt: row.pinned_at,
    icon: row.icon,
    iconColor: row.icon_color
  };
}

function orderByClause(
  sortBy: NoteSortField = 'updatedAt',
  sortDirection?: NoteSortDirection
): string {
  const dir =
    sortDirection ??
    (sortBy === 'title' || sortBy === 'position' ? 'asc' : 'desc');
  const sqlDir = dir === 'asc' ? 'ASC' : 'DESC';
  switch (sortBy) {
    case 'updatedAt':
      return `ORDER BY updated_at ${sqlDir}, id ASC`;
    case 'createdAt':
      return `ORDER BY created_at ${sqlDir}, id ASC`;
    case 'title':
      return `ORDER BY title COLLATE NOCASE ${sqlDir}, id ASC`;
    case 'position':
      return `ORDER BY position ${sqlDir}, updated_at DESC, id ASC`;
  }
}

function meetingStatusFromRow(status: string, pausedAt: number | null): string {
  return status === 'recording' && pausedAt !== null ? 'paused' : status;
}

function columnCountFromSchema(raw: string): number {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function buildFilterSql(query: NoteListQuery): {
  cte: string;
  where: string;
  params: (string | number)[];
} {
  const cteParts: string[] = [];
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (
    query.recursive === true &&
    query.parentId !== undefined &&
    query.parentId !== null
  ) {
    cteParts.push(
      'parent_scope(id) AS (' +
        'SELECT id FROM notes WHERE parent_id = ? ' +
        'UNION ' +
        'SELECT n.id FROM notes n JOIN parent_scope s ON n.parent_id = s.id' +
        ')'
    );
    params.push(query.parentId);
    conditions.push('id IN (SELECT id FROM parent_scope)');
  }

  if (query.recursive === true && query.groupId !== undefined) {
    cteParts.push(
      'group_scope(id) AS (' +
        'SELECT id FROM notes WHERE group_id = ? ' +
        'UNION ' +
        'SELECT n.id FROM notes n JOIN group_scope s ON n.parent_id = s.id' +
        ')'
    );
    params.push(query.groupId);
    conditions.push('id IN (SELECT id FROM group_scope)');
  }

  if (query.isUngroupedOnly === true) {
    conditions.push('group_id IS NULL');
  } else if (query.groupId !== undefined && query.recursive !== true) {
    conditions.push('group_id = ?');
    params.push(query.groupId);
  }

  if (query.parentId === null) {
    conditions.push('parent_id IS NULL');
  } else if (query.parentId !== undefined && query.recursive !== true) {
    conditions.push('parent_id = ?');
    params.push(query.parentId);
  }

  if (query.databaseId !== undefined) {
    conditions.push('database_id = ?');
    params.push(query.databaseId);
  }

  if (query.kind === 'top_level') {
    conditions.push('parent_id IS NULL AND database_id IS NULL');
  } else if (query.kind === 'subpage') {
    conditions.push('parent_id IS NOT NULL AND database_id IS NULL');
  } else if (query.kind === 'database_row') {
    conditions.push('database_id IS NOT NULL');
  }

  if (query.pinnedOnly === true) {
    conditions.push('pinned_at IS NOT NULL');
  }

  const cte =
    cteParts.length > 0 ? `WITH RECURSIVE ${cteParts.join(', ')} ` : '';
  const where =
    conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
  return { cte, where, params };
}

/**
 * SQLite adapter for notes. Mirrors `SqliteNoteRepository` in the Rust core:
 * every mutation is one transaction (`BEGIN IMMEDIATE`, so a read-then-write
 * never loses a race against the app's writer) that checks its invariants.
 * Writes that set content rebuild the note's link index and title changes
 * propagate to linking notes in that same transaction (contract §9.3–9.4).
 * Tree changes keep the parents' page markers in sync (contract §13): create
 * with a parent, moveToParent and delete rewrite the parent's content (bumping
 * its `version` and `updated_at`) only when it actually changes.
 */
export class NoteRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  listFiltered(query: NoteListQuery): NoteListPage {
    const run = this.#database.transaction((): NoteListPage => {
      const { cte, where, params } = buildFilterSql(query);
      const countRow = this.#database
        .query<{ total: number }, (string | number)[]>(
          `${cte}SELECT COUNT(*) AS total FROM notes${where}`
        )
        .get(...params);
      const total = countRow?.total ?? 0;
      const order = orderByClause(query.sortBy, query.sortDirection);
      const offset = query.offset ?? 0;
      let limitClause = '';
      const selectParams = [...params];
      if (query.limit !== undefined) {
        limitClause = ' LIMIT ? OFFSET ?';
        selectParams.push(query.limit, offset);
      } else if (offset > 0) {
        limitClause = ' LIMIT -1 OFFSET ?';
        selectParams.push(offset);
      }
      const rows = this.#database
        .query<NoteSummaryRow, (string | number)[]>(
          `${cte}SELECT ${SUMMARY_COLUMNS} FROM notes${where} ${order}${limitClause}`
        )
        .all(...selectParams)
        .map(toSummary);
      return {
        notes: rows,
        total,
        hasMore: offset + rows.length < total
      };
    });
    return run.deferred();
  }

  /** Full notes matching structural filters (used by filtered search). */
  listFullFiltered(query: NoteListQuery): Note[] {
    const { cte, where, params } = buildFilterSql(query);
    const order = orderByClause(query.sortBy, query.sortDirection);
    return this.#database
      .query<NoteRow, (string | number)[]>(
        `${cte}SELECT ${NOTE_COLUMNS} FROM notes${where} ${order}`
      )
      .all(...params)
      .map(toNote);
  }

  /** Ancestors, direct children, hosted databases and hosted meetings of one note. */
  getRelations(id: NoteId): NoteRelations | null {
    const run = this.#database.transaction((): NoteRelations | null => {
      if (!this.#exists(id)) {
        return null;
      }
      const ancestorRows = this.#database
        .query<{ id: string; title: string; depth: number }, [string]>(
          'WITH RECURSIVE chain(id, title, parent_id, depth) AS (' +
            'SELECT p.id, p.title, p.parent_id, 1 ' +
            'FROM notes n JOIN notes p ON p.id = n.parent_id WHERE n.id = ?1 ' +
            'UNION ALL ' +
            'SELECT p.id, p.title, p.parent_id, c.depth + 1 ' +
            'FROM chain c JOIN notes p ON p.id = c.parent_id' +
            ') SELECT id, title, depth FROM chain ORDER BY depth DESC'
        )
        .all(id);
      const ancestors: NoteRef[] = ancestorRows.map(row => ({
        id: row.id as NoteId,
        title: row.title
      }));
      const children = this.#database
        .query<NoteSummaryRow, [string]>(
          `SELECT ${SUMMARY_COLUMNS} FROM notes ` +
            `WHERE parent_id = ? AND database_id IS NULL ${LIST_ORDER}`
        )
        .all(id)
        .map(toSummary);
      const databases: NoteRelationDatabase[] = this.#database
        .query<
          { id: string; name: string; schema: string; row_count: number },
          [string]
        >(
          'SELECT d.id, d.name, d.schema, ' +
            '(SELECT COUNT(*) FROM notes r WHERE r.database_id = d.id) AS row_count ' +
            'FROM databases d WHERE d.host_note_id = ? ' +
            'ORDER BY d.name COLLATE NOCASE ASC, d.id ASC'
        )
        .all(id)
        .map(row => ({
          id: row.id as DatabaseId,
          name: row.name,
          columnCount: columnCountFromSchema(row.schema),
          rowCount: row.row_count
        }));
      const meetings: NoteRelationMeeting[] = this.#database
        .query<
          {
            id: string;
            title: string;
            status: string;
            paused_at: number | null;
            kind: string;
            segment_count: number;
          },
          [string]
        >(
          'SELECT m.id, m.title, m.status, m.paused_at, m.kind, ' +
            '(SELECT COUNT(*) FROM meeting_segments s WHERE s.meeting_id = m.id) AS segment_count ' +
            'FROM meetings m WHERE m.note_id = ? ' +
            'ORDER BY m.created_at DESC, m.id ASC'
        )
        .all(id)
        .map(row => ({
          id: row.id,
          title: row.title,
          status: meetingStatusFromRow(row.status, row.paused_at),
          kind: row.kind,
          segmentCount: row.segment_count
        }));
      return { ancestors, children, databases, meetings };
    });
    return run.deferred();
  }

  /** Snapshot of groups, notes, hosted databases and hosted meetings for tree building. */
  getTreeData(): NoteTreeRawData {
    const run = this.#database.transaction((): NoteTreeRawData => {
      const groups = this.#database
        .query<{ id: string; name: string; position: number }, []>(
          'SELECT id, name, position FROM groups ORDER BY position ASC, id ASC'
        )
        .all()
        .map(row => ({
          id: row.id as GroupId,
          name: row.name,
          position: row.position
        }));
      const notes = this.#database
        .query<NoteSummaryRow, []>(
          `SELECT ${SUMMARY_COLUMNS} FROM notes ORDER BY position ASC, updated_at DESC, id ASC`
        )
        .all()
        .map(toSummary);
      const databasesByHost = new Map<string, NoteRelationDatabase[]>();
      const dbRows = this.#database
        .query<
          {
            id: string;
            host_note_id: string;
            name: string;
            schema: string;
            row_count: number;
          },
          []
        >(
          'SELECT d.id, d.host_note_id, d.name, d.schema, ' +
            '(SELECT COUNT(*) FROM notes r WHERE r.database_id = d.id) AS row_count ' +
            'FROM databases d ORDER BY d.name COLLATE NOCASE ASC, d.id ASC'
        )
        .all();
      for (const row of dbRows) {
        const list = databasesByHost.get(row.host_note_id) ?? [];
        list.push({
          id: row.id as DatabaseId,
          name: row.name,
          columnCount: columnCountFromSchema(row.schema),
          rowCount: row.row_count
        });
        databasesByHost.set(row.host_note_id, list);
      }
      const meetingsByHost = new Map<string, NoteRelationMeeting[]>();
      const meetingRows = this.#database
        .query<
          {
            id: string;
            note_id: string;
            title: string;
            status: string;
            paused_at: number | null;
            kind: string;
            segment_count: number;
          },
          []
        >(
          'SELECT m.id, m.note_id, m.title, m.status, m.paused_at, m.kind, ' +
            '(SELECT COUNT(*) FROM meeting_segments s WHERE s.meeting_id = m.id) AS segment_count ' +
            'FROM meetings m WHERE m.note_id IS NOT NULL ' +
            'ORDER BY m.created_at DESC, m.id ASC'
        )
        .all();
      for (const row of meetingRows) {
        const list = meetingsByHost.get(row.note_id) ?? [];
        list.push({
          id: row.id,
          title: row.title,
          status: meetingStatusFromRow(row.status, row.paused_at),
          kind: row.kind,
          segmentCount: row.segment_count
        });
        meetingsByHost.set(row.note_id, list);
      }
      return { groups, notes, databasesByHost, meetingsByHost };
    });
    return run.deferred();
  }

  /** Targeted text replacement in one transaction guarded by `expectedVersion`. */
  patch(
    id: NoteId,
    expectedVersion: number,
    oldText: string,
    newText: string,
    replaceAll: boolean,
    now: number
  ): PatchNoteOutcome {
    const run = this.#database.transaction((): PatchNoteOutcome => {
      const current = this.#load(id);
      if (current === null) {
        return { kind: 'not_found' };
      }
      if (current.version !== expectedVersion) {
        return { kind: 'version_mismatch', currentVersion: current.version };
      }
      let count = 0;
      let cursor = 0;
      while (true) {
        const idx = current.content.indexOf(oldText, cursor);
        if (idx === -1) {
          break;
        }
        count += 1;
        cursor = idx + oldText.length;
      }
      if (count === 0) {
        return { kind: 'old_text_not_found' };
      }
      if (count > 1 && !replaceAll) {
        return { kind: 'old_text_ambiguous', count };
      }
      const nextContent = replaceAll
        ? current.content.replaceAll(oldText, newText)
        : current.content.replace(oldText, newText);
      if (utf8ByteLength(nextContent) > MAX_NOTE_CONTENT_BYTES) {
        return { kind: 'content_too_large' };
      }
      const changed = this.#database
        .query(
          'UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 ' +
            'WHERE id = ?1 AND version = ?4'
        )
        .run(id, nextContent, now, expectedVersion).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch', currentVersion: current.version };
      }
      this.#writeLinkIndex(id, nextContent);
      return {
        kind: 'patched',
        note: this.#loadOrThrow(id),
        replacements: replaceAll ? count : 1
      };
    });
    return run.immediate();
  }

  noteExists(noteId: NoteId): boolean {
    return this.#exists(noteId);
  }

  databaseExists(databaseId: DatabaseId): boolean {
    return (
      this.#database
        .query<{ found: number }, [string]>(
          'SELECT 1 AS found FROM databases WHERE id = ?'
        )
        .get(databaseId) !== null
    );
  }

  list(filter: NoteListFilter): NoteSummary[] {
    switch (filter.kind) {
      case 'all':
        return this.#database
          .query<NoteSummaryRow, []>(
            `SELECT ${SUMMARY_COLUMNS} FROM notes ${LIST_ORDER}`
          )
          .all()
          .map(toSummary);
      case 'ungrouped':
        return this.#database
          .query<NoteSummaryRow, []>(
            `SELECT ${SUMMARY_COLUMNS} FROM notes WHERE group_id IS NULL ${LIST_ORDER}`
          )
          .all()
          .map(toSummary);
      case 'group':
        return this.#database
          .query<NoteSummaryRow, [string]>(
            `SELECT ${SUMMARY_COLUMNS} FROM notes WHERE group_id = ? ${LIST_ORDER}`
          )
          .all(filter.groupId)
          .map(toSummary);
    }
  }

  /** Same statement as the Rust core's `search` (escaped `LIKE`, `ESCAPE '\'`). */
  search(query: SearchQuery, limit: number): SearchMatch[] {
    return this.#database
      .query<NoteRow, [string, number]>(
        `SELECT ${NOTE_COLUMNS} FROM notes ` +
          "WHERE title LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\' " +
          `${LIST_ORDER} LIMIT ?2`
      )
      .all(toLikePattern(query), limit)
      .map(row => {
        const { content, ...summary } = row;
        return { summary: toSummary(summary), content };
      });
  }

  get(id: NoteId): Note | null {
    return this.#load(id);
  }

  groupExists(groupId: GroupId): boolean {
    return this.#groupExists(groupId);
  }

  create(note: NewNote): CreateNoteOutcome {
    const run = this.#database.transaction((): CreateNoteOutcome => {
      if (note.groupId !== null && !this.#groupExists(note.groupId)) {
        return { kind: 'group_not_found' };
      }
      if (note.parentId !== null && !this.#exists(note.parentId)) {
        return { kind: 'parent_not_found' };
      }
      const id = randomUUID() as NoteId;
      // A new note has no children, so it cannot create a cycle. It is listed
      // first in its group (contract §3.1).
      this.#database
        .query(
          'INSERT INTO notes (id, title, title_key, content, group_id, parent_id, version, created_at, updated_at, position, icon, icon_color) ' +
            'VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7, ?8, ?9, ?10)'
        )
        .run(
          id,
          note.title,
          normalizeLinkKey(note.title),
          note.content,
          note.groupId,
          note.parentId,
          note.now,
          this.#topPosition(note.groupId, id),
          note.icon,
          note.iconColor
        );
      this.#writeLinkIndex(id, note.content);
      if (note.parentId !== null) {
        this.#rewriteParentContent(note.parentId, note.now, content =>
          appendPageMarker(content, id)
        );
      }
      return { kind: 'created', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  /** Optimistic concurrency: writes only when the stored version is `expectedVersion`. */
  update(
    id: NoteId,
    changes: NoteChanges,
    expectedVersion: number,
    now: number
  ): UpdateNoteOutcome {
    const run = this.#database.transaction((): UpdateNoteOutcome => {
      const current = this.#load(id);
      if (current === null) {
        return { kind: 'not_found' };
      }
      if (current.version !== expectedVersion) {
        return { kind: 'version_mismatch', currentVersion: current.version };
      }
      const title = changes.title ?? current.title;
      const content = changes.content ?? current.content;
      const oldKey = normalizeLinkKey(current.title);
      const newKey = normalizeLinkKey(title);
      const isRename = oldKey !== newKey;
      const wasResolution = isRename && this.#resolveKey(oldKey) === id;
      const changed = this.#database
        .query(
          'UPDATE notes SET title = ?2, title_key = ?3, content = ?4, version = version + 1, ' +
            'updated_at = ?5 WHERE id = ?1 AND version = ?6'
        )
        .run(id, title, newKey, content, now, expectedVersion).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch', currentVersion: current.version };
      }
      this.#writeLinkIndex(id, content);
      if (
        wasResolution &&
        isLinkableTitle(title) &&
        this.#resolveKey(newKey) === id
      ) {
        this.#propagateRename(id, current.title, title, now);
      }
      return { kind: 'updated', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  /**
   * Reads the content, applies `transform`, and writes it back in ONE
   * transaction, bumping `version` exactly like an update.
   */
  append(
    id: NoteId,
    transform: ContentTransform,
    now: number
  ): AppendNoteOutcome {
    const run = this.#database.transaction((): AppendNoteOutcome => {
      const current = this.#load(id);
      if (current === null) {
        return { kind: 'not_found' };
      }
      const content = transform(current.content);
      this.#database
        .query(
          'UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 ' +
            'WHERE id = ?1 AND version = ?4'
        )
        .run(id, content, now, current.version);
      this.#writeLinkIndex(id, content);
      return { kind: 'appended', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  /**
   * Deletes the note (its descendants by cascade, the meetings they host by
   * the v15 trigger) and its parent's marker. Refused while a meeting hosted
   * by the note or a note below it is recording or paused (contract §14).
   */
  delete(id: NoteId, now: number): DeleteNoteOutcome {
    const run = this.#database.transaction((): DeleteNoteOutcome => {
      const live = this.#database
        .query<{ live: number }, [string]>(
          'WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT n.id FROM notes n ' +
            'JOIN tree t ON n.parent_id = t.id) ' +
            'SELECT EXISTS (SELECT 1 FROM meetings m JOIN tree t ON m.note_id = t.id ' +
            "WHERE m.status = 'recording') AS live"
        )
        .get(id);
      if (live !== null && live.live !== 0) {
        return 'live_meeting';
      }
      const page = this.#database
        .query<{ parent_id: string | null }, [string]>(
          'SELECT parent_id FROM notes WHERE id = ? AND database_id IS NULL'
        )
        .get(id);
      if (page !== null && page.parent_id !== null) {
        this.#rewriteParentContent(page.parent_id, now, content =>
          removePageMarkers(content, id)
        );
      }
      return this.#database.query('DELETE FROM notes WHERE id = ?').run(id)
        .changes > 0
        ? 'deleted'
        : 'not_found';
    });
    return run.immediate();
  }

  /**
   * Reparents an ordinary page and bumps `version` (guarded by `expectedVersion`).
   * Database rows are refused: they move through the database use cases.
   */
  moveToParent(
    id: NoteId,
    expectedVersion: number,
    parentId: NoteId | null,
    now: number
  ): MoveNoteToParentOutcome {
    const run = this.#database.transaction((): MoveNoteToParentOutcome => {
      const current = this.#load(id);
      if (current === null) {
        return { kind: 'note_not_found' };
      }
      if (current.version !== expectedVersion) {
        return { kind: 'version_mismatch' };
      }
      if (current.databaseId !== null) {
        return { kind: 'is_database_row' };
      }
      if (parentId !== null) {
        if (!this.#exists(parentId)) {
          return { kind: 'parent_not_found' };
        }
        if (isSelfOrDescendant(this.#database, parentId, id)) {
          return { kind: 'into_own_descendant' };
        }
      }
      // A page that becomes top-level is listed first in its group (§3.1).
      const position =
        parentId === null && current.parentId !== null
          ? this.#topPosition(current.groupId, id)
          : null;
      const changed = this.#database
        .query(
          'UPDATE notes SET parent_id = ?2, version = version + 1, updated_at = ?3, ' +
            'position = COALESCE(?5, position) ' +
            'WHERE id = ?1 AND version = ?4 AND database_id IS NULL'
        )
        .run(id, parentId, now, expectedVersion, position).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch' };
      }
      if (current.parentId !== parentId) {
        if (current.parentId !== null) {
          this.#rewriteParentContent(current.parentId, now, content =>
            removePageMarkers(content, id)
          );
        }
        if (parentId !== null) {
          this.#rewriteParentContent(parentId, now, content =>
            appendPageMarker(content, id)
          );
        }
      }
      return { kind: 'moved', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  /** Moving does not bump `version`: it never conflicts with content edits. */
  moveToGroup(
    id: NoteId,
    groupId: GroupId | null,
    now: number
  ): MoveNoteOutcome {
    const run = this.#database.transaction((): MoveNoteOutcome => {
      if (groupId !== null && !this.#groupExists(groupId)) {
        return { kind: 'group_not_found' };
      }
      // The note is listed first in its new group (contract §3.1).
      const changed = this.#database
        .query(
          'UPDATE notes SET group_id = ?2, updated_at = ?3, position = ?4 WHERE id = ?1'
        )
        .run(id, groupId, now, this.#topPosition(groupId, id)).changes;
      if (changed === 0) {
        return { kind: 'note_not_found' };
      }
      return { kind: 'moved', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  /**
   * Pins (`pinnedAt` set) or unpins (`null`) a note in one transaction and
   * returns it; `null` when the note does not exist. Pinning keeps the first
   * `pinned_at` of a pinned note. Neither touches `version` or `updated_at`
   * (contract §3.2), like the Rust core's `write_pin`.
   */
  setPin(id: NoteId, pinnedAt: number | null): Note | null {
    const run = this.#database.transaction((): Note | null => {
      if (!this.#exists(id)) {
        return null;
      }
      this.#database
        .query(
          'UPDATE notes SET pinned_at = ?2 ' +
            'WHERE id = ?1 AND (?2 IS NULL OR pinned_at IS NULL)'
        )
        .run(id, pinnedAt);
      return this.#loadOrThrow(id);
    });
    return run.immediate();
  }

  /**
   * Updates the note's icon and tint color in one transaction (`null` clears).
   * Metadata only: never touches `version` or `updated_at` (contract §3.3).
   */
  setIcon(
    id: NoteId,
    icon: NoteIcon | null,
    iconColor: NoteIconColor | null
  ): Note | null {
    const run = this.#database.transaction((): Note | null => {
      if (!this.#exists(id)) {
        return null;
      }
      this.#database
        .query('UPDATE notes SET icon = ?2, icon_color = ?3 WHERE id = ?1')
        .run(id, icon, iconColor);
      return this.#loadOrThrow(id);
    });
    return run.immediate();
  }

  /**
   * Position that lists a note first among the top-level notes of `groupId`
   * (`excludedId` ignored), as the Rust core does (contract §3.1).
   */
  #topPosition(groupId: GroupId | null, excludedId: NoteId): number {
    const row = this.#database
      .query<{ min_position: number | null }, [GroupId | null, NoteId]>(
        'SELECT MIN(position) AS min_position FROM notes WHERE group_id IS ?1 ' +
          'AND parent_id IS NULL AND database_id IS NULL AND id <> ?2'
      )
      .get(groupId, excludedId);
    const min = row?.min_position ?? null;
    return min === null ? 0 : min - 1;
  }

  /** Every note's title, in resolution priority order (oldest first). */
  listTitles(): NoteTitleEntry[] {
    return this.#database
      .query<
        {
          id: string;
          title: string;
          created_at: number;
          icon: string | null;
          icon_color: string | null;
        },
        []
      >(
        'SELECT id, title, created_at, icon, icon_color FROM notes ORDER BY created_at ASC, id ASC'
      )
      .all()
      .map(row => ({
        id: row.id as NoteId,
        title: row.title,
        createdAt: row.created_at,
        icon: row.icon,
        iconColor: row.icon_color
      }));
  }

  /** Note a link with this normalized key resolves to (contract §9.2). */
  resolveKey(key: string): NoteId | null {
    return this.#resolveKey(key);
  }

  /** Notes linking to `id`, newest first; `null` when the note does not exist. */
  backlinks(id: NoteId): Backlink[] | null {
    const row = this.#database
      .query<{ title_key: string }, [string]>(
        'SELECT title_key FROM notes WHERE id = ?'
      )
      .get(id);
    if (row === null) {
      return null;
    }
    const key = row.title_key;
    if (this.#resolveKey(key) !== id) {
      return [];
    }
    return this.#database
      .query<BacklinkRow, [string, string]>(
        'SELECT n.id, n.title, n.content, n.group_id, n.version, n.created_at, ' +
          'n.updated_at, n.parent_id, n.database_id, n.pinned_at, n.icon, n.icon_color, COUNT(*) AS link_count ' +
          'FROM note_links l JOIN notes n ON n.id = l.source_note_id ' +
          'WHERE l.target_key = ?1 AND l.source_note_id <> ?2 ' +
          'GROUP BY n.id ORDER BY n.updated_at DESC, n.id ASC'
      )
      .all(key, id)
      .map(({ link_count: linkCount, content, ...summary }) => {
        const link = extractLinks(content).find(
          candidate => normalizeLinkKey(candidate.target) === key
        );
        return {
          note: toSummary(summary),
          snippet:
            link === undefined
              ? ''
              : snippetAround(content, link.from, link.to),
          linkCount
        };
      });
  }

  /** Every note and every distinct (source, key) reference (contract §9.5). */
  graph(): NoteGraphData {
    const notes = this.list({ kind: 'all' });
    const links = this.#database
      .query<GraphLinkRow, []>(
        // Bare columns with MIN() come from the first link of each pair.
        'SELECT l.source_note_id, l.target_key, l.target_title, MIN(l.position) AS first_position, ' +
          '(SELECT t.id FROM notes t WHERE t.title_key = l.target_key ' +
          'ORDER BY t.created_at ASC, t.id ASC LIMIT 1) AS target_id ' +
          'FROM note_links l GROUP BY l.source_note_id, l.target_key ' +
          'ORDER BY l.source_note_id ASC, MIN(l.position) ASC'
      )
      .all()
      .filter(row => row.target_id !== row.source_note_id)
      .map((row): NoteGraphLink => ({
        sourceId: row.source_note_id as NoteId,
        targetId: row.target_id as NoteId | null,
        targetKey: row.target_key,
        targetTitle: row.target_title
      }));
    return { notes, links };
  }

  /** Replaces the link index rows of `noteId` with the links of `content`. */
  #writeLinkIndex(noteId: string, content: string): void {
    this.#database
      .query('DELETE FROM note_links WHERE source_note_id = ?')
      .run(noteId);
    const insert = this.#database.query(
      'INSERT INTO note_links (source_note_id, position, target_title, target_key, alias) ' +
        'VALUES (?1, ?2, ?3, ?4, ?5)'
    );
    indexedLinks(content).forEach((link, position) => {
      insert.run(
        noteId,
        position,
        link.target,
        normalizeLinkKey(link.target),
        link.alias
      );
    });
  }

  /**
   * Rewrites a parent's content with `edit` (contract §13), inside the
   * caller's transaction. A missing parent, an unchanged content (`null`) or a
   * content over the limit leaves the parent as it is; otherwise it gets
   * `version + 1`, `updated_at = now` and a rebuilt link index.
   */
  #rewriteParentContent(
    parentId: string,
    now: number,
    edit: (content: string) => string | null
  ): void {
    const row = this.#database
      .query<{ content: string }, [string]>(
        'SELECT content FROM notes WHERE id = ?'
      )
      .get(parentId);
    const next = row === null ? null : edit(row.content);
    if (next === null || utf8ByteLength(next) > MAX_NOTE_CONTENT_BYTES) {
      return;
    }
    this.#database
      .query(
        'UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1'
      )
      .run(parentId, next, now);
    this.#writeLinkIndex(parentId, next);
  }

  /** Resolution rule (contract §9.2): the oldest note with the key. */
  #resolveKey(key: string): NoteId | null {
    const row = this.#database
      .query<{ id: string }, [string]>(
        'SELECT id FROM notes WHERE title_key = ? ORDER BY created_at ASC, id ASC LIMIT 1'
      )
      .get(key);
    return row === null ? null : (row.id as NoteId);
  }

  /** Rewrites links to the renamed note in every other note (contract §9.4). */
  #propagateRename(
    noteId: string,
    oldTitle: string,
    newTitle: string,
    now: number
  ): void {
    const sources = this.#database
      .query<{ id: string; content: string }, [string, string]>(
        'SELECT n.id, n.content FROM notes n WHERE n.id <> ?2 AND EXISTS ' +
          '(SELECT 1 FROM note_links l WHERE l.source_note_id = n.id AND l.target_key = ?1) ' +
          'ORDER BY n.id'
      )
      .all(normalizeLinkKey(oldTitle), noteId);
    for (const source of sources) {
      const rewritten = rewriteLinks(source.content, oldTitle, newTitle);
      if (
        rewritten === source.content ||
        utf8ByteLength(rewritten) > MAX_NOTE_CONTENT_BYTES
      ) {
        continue;
      }
      this.#database
        .query(
          'UPDATE notes SET content = ?2, version = version + 1, updated_at = ?3 WHERE id = ?1'
        )
        .run(source.id, rewritten, now);
      this.#writeLinkIndex(source.id, rewritten);
    }
  }

  #load(id: string): Note | null {
    const row = this.#database
      .query<NoteRow, [string]>(
        `SELECT ${NOTE_COLUMNS} FROM notes WHERE id = ?`
      )
      .get(id);
    return row === null ? null : toNote(row);
  }

  #loadOrThrow(id: string): Note {
    const note = this.#load(id);
    if (note === null) {
      throw new Error(
        'A note written in this transaction could not be read back.'
      );
    }
    return note;
  }

  #exists(noteId: string): boolean {
    return (
      this.#database
        .query<{ found: number }, [string]>(
          'SELECT 1 AS found FROM notes WHERE id = ?'
        )
        .get(noteId) !== null
    );
  }

  #groupExists(groupId: GroupId): boolean {
    return (
      this.#database
        .query<{ found: number }, [string]>(
          'SELECT 1 AS found FROM groups WHERE id = ?'
        )
        .get(groupId) !== null
    );
  }
}
