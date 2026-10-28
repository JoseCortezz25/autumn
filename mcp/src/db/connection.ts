import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { BUSY_TIMEOUT_MS, SCHEMA_VERSION } from '../shared/contract';

/** Startup failure; its message is printed to stderr before exiting. */
export class DatabaseStartupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseStartupError';
  }
}

/** Reads a single-valued pragma (`pragma` is always a constant from this module). */
function readPragma(database: Database, pragma: string): unknown {
  const row = database
    .query<Record<string, unknown>, []>(`PRAGMA ${pragma}`)
    .get();
  if (row === null) {
    throw new DatabaseStartupError(`PRAGMA ${pragma} returned no value.`);
  }
  return Object.values(row)[0];
}

/** Applies the same per-connection pragmas as the Rust core (`persistence::configure`). */
function configure(database: Database): void {
  database.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  database.run('PRAGMA foreign_keys = ON');
  const journalMode = readPragma(database, 'journal_mode = WAL');
  if (String(journalMode).toLowerCase() !== 'wal') {
    throw new DatabaseStartupError('The database could not enable WAL mode.');
  }
  database.run('PRAGMA synchronous = NORMAL');
  if (Number(readPragma(database, 'foreign_keys')) !== 1) {
    throw new DatabaseStartupError(
      'The database could not enable foreign keys.'
    );
  }
}

/** Reads `PRAGMA user_version` (the schema version owned by the Rust core). */
export function readSchemaVersion(database: Database): number {
  return Number(readPragma(database, 'user_version'));
}

function assertSchemaVersion(database: Database): void {
  const found = readSchemaVersion(database);
  if (found === SCHEMA_VERSION) {
    return;
  }
  const advice =
    found === 0
      ? 'The database has not been initialized. Open the notacion app once so it can create it.'
      : found > SCHEMA_VERSION
        ? 'It was migrated by a newer notacion app. Update the MCP server to the version bundled with that app.'
        : 'Open the notacion app once so it can migrate the database.';
  throw new DatabaseStartupError(
    `Database schema version mismatch: expected ${SCHEMA_VERSION}, found ${found}. ${advice}`
  );
}

/**
 * Opens an existing notacion database for reading and writing. Never creates
 * the file and never runs migrations: the Tauri app owns the schema.
 */
export function openDatabase(path: string): Database {
  if (!existsSync(path)) {
    throw new DatabaseStartupError(
      `No notacion database found at ${path}. Open the notacion app once so it can create it, or set NOTACION_DB_PATH.`
    );
  }
  let database: Database;
  try {
    database = new Database(path, { readwrite: true, create: false });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new DatabaseStartupError(
      `The database at ${path} could not be opened: ${reason}`
    );
  }
  try {
    configure(database);
    assertSchemaVersion(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}
