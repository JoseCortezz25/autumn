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
  const directory = mkdtempSync(join(tmpdir(), 'notacion-mcp-test-'));
  const path = join(directory, 'notacion.db');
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
    cleanup: () => rmSync(directory, { recursive: true, force: true })
  };
}
