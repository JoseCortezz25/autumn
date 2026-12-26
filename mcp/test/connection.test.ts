import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DatabaseStartupError,
  openDatabase,
  readSchemaVersion
} from '../src/db/connection';
import { SCHEMA_VERSION } from '../src/shared/contract';
import type { TempDatabase } from './test-database';
import { createTempDatabase } from './test-database';

let temp: TempDatabase | null = null;

afterEach(() => {
  temp?.cleanup();
  temp = null;
});

function pragma(
  database: ReturnType<typeof openDatabase>,
  name: string
): unknown {
  const row = database
    .query<Record<string, unknown>, []>(`PRAGMA ${name}`)
    .get();
  return row === null ? null : Object.values(row)[0];
}

describe('openDatabase', () => {
  test('applies the same pragmas as the Rust core', () => {
    temp = createTempDatabase();
    const database = openDatabase(temp.path);
    expect(String(pragma(database, 'journal_mode')).toLowerCase()).toBe('wal');
    expect(pragma(database, 'foreign_keys')).toBe(1);
    expect(pragma(database, 'busy_timeout')).toBe(5000);
    expect(readSchemaVersion(database)).toBe(SCHEMA_VERSION);
    database.close();
  });

  test.each([0, SCHEMA_VERSION + 1])('refuses user_version %p', userVersion => {
    temp = createTempDatabase({ userVersion });
    expect(() => openDatabase(temp?.path ?? '')).toThrow(DatabaseStartupError);
    expect(() => openDatabase(temp?.path ?? '')).toThrow(
      /schema version mismatch/
    );
  });

  test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17])(
    'refuses a v%p database (the app migrates it to v18 first)',
    userVersion => {
      expect(SCHEMA_VERSION).toBe(18);
      temp = createTempDatabase({ userVersion });
      expect(() => openDatabase(temp?.path ?? '')).toThrow(
        new RegExp(
          `expected 18, found ${userVersion}\\. Open the Autumn app once so it can migrate`
        )
      );
    }
  );

  test('refuses a missing file and never creates it', () => {
    const directory = mkdtempSync(join(tmpdir(), 'autumn-mcp-missing-'));
    const path = join(directory, 'autumn.db');
    try {
      expect(() => openDatabase(path)).toThrow(/Open the Autumn app once/);
      expect(existsSync(path)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
