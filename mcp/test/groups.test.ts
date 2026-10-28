import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { openDatabase } from '../src/db/connection';
import { GroupRepository } from '../src/features/groups/group-repository';
import {
  createGroup,
  deleteGroup,
  listGroups,
  renameGroup
} from '../src/features/groups/group-service';
import type { ErrorCode } from '../src/shared/app-error';
import { AppError } from '../src/shared/app-error';
import { MAX_GROUP_NAME_CHARS, MAX_GROUPS } from '../src/shared/contract';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

let temp: TempDatabase;
let database: Database;
let groups: GroupRepository;

beforeEach(() => {
  temp = createTempDatabase();
  database = openDatabase(temp.path);
  groups = new GroupRepository(database);
});

afterEach(() => {
  database.close();
  temp.cleanup();
});

function expectCode(action: () => unknown, code: ErrorCode): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return;
  }
  throw new Error(`Expected an AppError with code ${code}`);
}

describe('groups (contract §4)', () => {
  test('create trims names and assigns MAX(position) + 1', () => {
    const work = createGroup(groups, 'Work');
    const home = createGroup(groups, ' Home ');
    expect(work.position).toBe(0);
    expect(home.position).toBe(1);
    expect(home.name).toBe('Home');
    expect(listGroups(groups).map(group => group.name)).toEqual([
      'Work',
      'Home'
    ]);
    expect(work.createdAt).toBe(work.updatedAt);
  });

  test('names are bounded and free of control characters', () => {
    expect(
      createGroup(groups, '\u00e9'.repeat(MAX_GROUP_NAME_CHARS)).name
    ).toBe('\u00e9'.repeat(MAX_GROUP_NAME_CHARS));
    expectCode(
      () => createGroup(groups, 'x'.repeat(MAX_GROUP_NAME_CHARS + 1)),
      'validation_failed'
    );
    expectCode(() => createGroup(groups, '   '), 'validation_failed');
    expectCode(() => createGroup(groups, 'a\nb'), 'validation_failed');
  });

  test('names are unique with Unicode case folding', () => {
    createGroup(groups, 'Work');
    expectCode(() => createGroup(groups, 'wORK'), 'validation_failed');
    createGroup(groups, '\u00c9COLE');
    expectCode(() => createGroup(groups, '\u00e9cole'), 'validation_failed');
  });

  test('rename allows a case change of the same group but not collisions', () => {
    const work = createGroup(groups, 'Work');
    createGroup(groups, 'Home');
    expect(renameGroup(groups, work.id, 'WORK').name).toBe('WORK');
    expectCode(() => renameGroup(groups, work.id, 'home'), 'validation_failed');
    expectCode(
      () => renameGroup(groups, crypto.randomUUID(), 'X'),
      'not_found'
    );
  });

  test('delete reports missing and invalid ids', () => {
    const group = createGroup(groups, 'Temp');
    deleteGroup(groups, group.id);
    expectCode(() => deleteGroup(groups, group.id), 'not_found');
    expectCode(() => deleteGroup(groups, 'bogus'), 'validation_failed');
  });

  test(`at most ${MAX_GROUPS} groups`, () => {
    database.transaction(() => {
      const insert = database.query(
        'INSERT INTO groups (id, name, position, created_at, updated_at) VALUES (?, ?, ?, 0, 0)'
      );
      for (let index = 0; index < MAX_GROUPS; index += 1) {
        insert.run(crypto.randomUUID(), `Group ${index}`, index);
      }
    })();
    expectCode(() => createGroup(groups, 'One too many'), 'validation_failed');
  });
});
