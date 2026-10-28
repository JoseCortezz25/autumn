import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import type { GroupId } from '../groups/group-domain';
import type {
  MarkdownContent,
  Note,
  NoteId,
  NoteSummary,
  NoteTitle,
  SearchQuery
} from './note-domain';
import { toLikePattern } from './note-domain';

/** Persistence rows; never leave this module. */
interface NoteRow {
  id: string;
  title: string;
  content: string;
  group_id: string | null;
  version: number;
  created_at: number;
  updated_at: number;
}

type NoteSummaryRow = Omit<NoteRow, 'content'>;

const NOTE_COLUMNS =
  'id, title, content, group_id, version, created_at, updated_at';
const SUMMARY_COLUMNS = 'id, title, group_id, version, created_at, updated_at';
const LIST_ORDER = 'ORDER BY updated_at DESC, id ASC';

export type NoteListFilter =
  { kind: 'all' } | { kind: 'ungrouped' } | { kind: 'group'; groupId: GroupId };

export interface NewNote {
  title: NoteTitle;
  content: MarkdownContent;
  groupId: GroupId | null;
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
  { kind: 'created'; note: Note } | { kind: 'group_not_found' };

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

function toNote(row: NoteRow): Note {
  return {
    id: row.id as NoteId,
    title: row.title,
    content: row.content,
    groupId: row.group_id as GroupId | null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function toSummary(row: NoteSummaryRow): NoteSummary {
  return {
    id: row.id as NoteId,
    title: row.title,
    groupId: row.group_id as GroupId | null,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * SQLite adapter for notes. Mirrors `SqliteNoteRepository` in the Rust core:
 * every mutation is one transaction (`BEGIN IMMEDIATE`, so a read-then-write
 * never loses a race against the app's writer) that checks its invariants.
 */
export class NoteRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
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
      const id = randomUUID() as NoteId;
      this.#database
        .query(
          'INSERT INTO notes (id, title, content, group_id, version, created_at, updated_at) ' +
            'VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)'
        )
        .run(id, note.title, note.content, note.groupId, note.now);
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
      const changed = this.#database
        .query(
          'UPDATE notes SET title = ?2, content = ?3, version = version + 1, updated_at = ?4 ' +
            'WHERE id = ?1 AND version = ?5'
        )
        .run(
          id,
          changes.title ?? current.title,
          changes.content ?? current.content,
          now,
          expectedVersion
        ).changes;
      if (changed === 0) {
        return { kind: 'version_mismatch', currentVersion: current.version };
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
      return { kind: 'appended', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
  }

  delete(id: NoteId): boolean {
    const run = this.#database.transaction(
      (): boolean =>
        this.#database.query('DELETE FROM notes WHERE id = ?').run(id).changes >
        0
    );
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
      const changed = this.#database
        .query('UPDATE notes SET group_id = ?2, updated_at = ?3 WHERE id = ?1')
        .run(id, groupId, now).changes;
      if (changed === 0) {
        return { kind: 'note_not_found' };
      }
      return { kind: 'moved', note: this.#loadOrThrow(id) };
    });
    return run.immediate();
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
