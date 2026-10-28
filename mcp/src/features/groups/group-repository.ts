import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { MAX_GROUPS } from '../../shared/contract';
import type { Group, GroupId, GroupName } from './group-domain';
import { groupNameUniquenessKey } from './group-domain';

/** Persistence row; never leaves this module. */
interface GroupRow {
  id: string;
  name: string;
  position: number;
  created_at: number;
  updated_at: number;
}

const GROUP_COLUMNS = 'id, name, position, created_at, updated_at';

export type CreateGroupOutcome =
  | { kind: 'created'; group: Group }
  | { kind: 'name_taken' }
  | { kind: 'limit_reached' };

export type RenameGroupOutcome =
  | { kind: 'renamed'; group: Group }
  | { kind: 'not_found' }
  | { kind: 'name_taken' };

function toGroup(row: GroupRow): Group {
  return {
    id: row.id as GroupId,
    name: row.name,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/** SQLite adapter for groups. Mirrors `SqliteGroupRepository` in the Rust core. */
export class GroupRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  list(): Group[] {
    return this.#database
      .query<GroupRow, []>(
        `SELECT ${GROUP_COLUMNS} FROM groups ORDER BY position ASC, created_at ASC`
      )
      .all()
      .map(toGroup);
  }

  create(name: GroupName, now: number): CreateGroupOutcome {
    const run = this.#database.transaction((): CreateGroupOutcome => {
      const count =
        this.#database
          .query<{ total: number }, []>('SELECT COUNT(*) AS total FROM groups')
          .get()?.total ?? 0;
      if (count >= MAX_GROUPS) {
        return { kind: 'limit_reached' };
      }
      if (this.#isNameTaken(name, null)) {
        return { kind: 'name_taken' };
      }
      const position =
        this.#database
          .query<{ next: number }, []>(
            'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM groups'
          )
          .get()?.next ?? 0;
      const id = randomUUID() as GroupId;
      this.#database
        .query(
          'INSERT INTO groups (id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(id, name, position, now, now);
      return {
        kind: 'created',
        group: { id, name, position, createdAt: now, updatedAt: now }
      };
    });
    return run.immediate();
  }

  rename(id: GroupId, name: GroupName, now: number): RenameGroupOutcome {
    const run = this.#database.transaction((): RenameGroupOutcome => {
      if (this.#loadOne(id) === null) {
        return { kind: 'not_found' };
      }
      if (this.#isNameTaken(name, id)) {
        return { kind: 'name_taken' };
      }
      this.#database
        .query('UPDATE groups SET name = ?, updated_at = ? WHERE id = ?')
        .run(name, now, id);
      const group = this.#loadOne(id);
      return group === null
        ? { kind: 'not_found' }
        : { kind: 'renamed', group };
    });
    return run.immediate();
  }

  /** Notes of the deleted group become ungrouped via `ON DELETE SET NULL`. */
  delete(id: GroupId): boolean {
    const run = this.#database.transaction(
      (): boolean =>
        this.#database.query('DELETE FROM groups WHERE id = ?').run(id)
          .changes > 0
    );
    return run.immediate();
  }

  #loadOne(id: GroupId): Group | null {
    const row = this.#database
      .query<GroupRow, [string]>(
        `SELECT ${GROUP_COLUMNS} FROM groups WHERE id = ?`
      )
      .get(id);
    return row === null ? null : toGroup(row);
  }

  /** Unicode case-insensitive comparison (SQLite NOCASE only folds ASCII). */
  #isNameTaken(name: GroupName, exceptId: GroupId | null): boolean {
    const key = groupNameUniquenessKey(name);
    return this.#database
      .query<{ id: string; name: string }, []>('SELECT id, name FROM groups')
      .all()
      .some(
        row => row.id !== exceptId && groupNameUniquenessKey(row.name) === key
      );
  }
}
