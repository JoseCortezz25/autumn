import { Database } from 'bun:sqlite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Rust-owned migrations; read at test time so the schema never drifts. */
export const MIGRATIONS_DIRECTORY = resolve(
  import.meta.dir,
  '../../src-tauri/src/persistence/migrations'
);

/** Migration SQL files in apply order (`v001_*.sql`, `v002_*.sql`, ...). */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIRECTORY)
    .filter(name => /^v\d{3}_.+\.sql$/.test(name))
    .sort();
}

const CLEANUP_ATTEMPTS = 10;
const CLEANUP_RETRY_DELAY_MS = 50;
/** What Windows reports while some handle on the database is still open. */
const LOCKED_FILE_CODES: ReadonlySet<string> = new Set([
  'EBUSY',
  'EPERM',
  'ENOTEMPTY'
]);

function isLockedFileError(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    LOCKED_FILE_CODES.has(error.code)
  );
}

/**
 * Deletes a temporary database directory, also right after `database.close()`
 * on Windows, where an open file cannot be deleted.
 *
 * `bun:sqlite` caches 20 statements per connection (`MAX_QUERY_CACHE_SIZE`)
 * and `close()` finalizes only those. A test that runs more distinct queries
 * leaves the rest open, and SQLite keeps the file locked until they are
 * garbage collected, so each retry collects first. `rmSync`'s `maxRetries`
 * cannot replace this: Bun ignores it, and waiting alone collects nothing.
 */
function removeDatabaseDirectory(directory: string): void {
  for (let attempt = 1; ; attempt += 1) {
    try {
      rmSync(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === CLEANUP_ATTEMPTS || !isLockedFileError(error)) {
        throw error;
      }
      Bun.gc(true);
      Bun.sleepSync(CLEANUP_RETRY_DELAY_MS);
    }
  }
}

export interface TempDatabase {
  path: string;
  cleanup: () => void;
}

/**
 * Creates a database file exactly like the app does: WAL, every migration in
 * its own transaction, `user_version` set to the migration count (or
 * `userVersion` when given, to simulate mismatches).
 */
export function createTempDatabase(
  options: { userVersion?: number } = {}
): TempDatabase {
  const directory = mkdtempSync(join(tmpdir(), 'autumn-mcp-test-'));
  const path = join(directory, 'autumn.db');
  const database = new Database(path, { create: true, readwrite: true });
  database.run('PRAGMA journal_mode = WAL');
  database.run('PRAGMA foreign_keys = ON');
  const files = migrationFiles();
  files.forEach((file, index) => {
    const sql = readFileSync(join(MIGRATIONS_DIRECTORY, file), 'utf8');
    database.transaction(() => {
      database.run(sql);
      database.run(`PRAGMA user_version = ${index + 1}`);
    })();
  });
  if (options.userVersion !== undefined) {
    database.run(`PRAGMA user_version = ${options.userVersion}`);
  }
  database.close();
  return {
    path,
    cleanup: () => removeDatabaseDirectory(directory)
  };
}
