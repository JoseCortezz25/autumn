/**
 * Limits from `docs/contracts/notes-contract.md`. They are duplicated on
 * purpose (the compiled binary is self-contained); `test/contract.test.ts`
 * fails when they drift from `docs/contracts/notes-contract.json`, and the Rust
 * core asserts the same JSON against its own constants.
 */
export const APP_IDENTIFIER = 'com.alfonsochavarro.notacion';
export const DATABASE_FILE_NAME = 'notacion.db';
/** `PRAGMA user_version` this build was written for. Never migrate. */
export const SCHEMA_VERSION = 1;
export const BUSY_TIMEOUT_MS = 5000;

export const MAX_NOTE_TITLE_CHARS = 200;
export const MAX_NOTE_CONTENT_BYTES = 1_048_576;
export const DEFAULT_NOTE_TITLE = 'Untitled';

export const MAX_SEARCH_QUERY_CHARS = 200;
export const MAX_SEARCH_RESULTS = 500;

export const MAX_GROUP_NAME_CHARS = 80;
export const MAX_GROUPS = 500;
