import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { createTempDatabase } from './test-database';

/** More distinct statements than `bun:sqlite` caches (and so finalizes). */
const UNCACHED_STATEMENT_COUNT = 60;

test('cleanup deletes the directory even when close() left statements open', () => {
  const temp = createTempDatabase();
  const database = new Database(temp.path, { readwrite: true });
  for (let index = 0; index < UNCACHED_STATEMENT_COUNT; index += 1) {
    database.query(`SELECT ${index} AS value`).get();
  }
  database.close();

  temp.cleanup();

  expect(existsSync(dirname(temp.path))).toBe(false);
});
