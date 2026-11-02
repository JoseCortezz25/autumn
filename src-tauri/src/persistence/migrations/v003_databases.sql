-- v3: databases inside notes (Notion-style). Never edit once released.
-- A database is hosted by a note; its rows are child notes of the host with
-- `database_id` set. Column definitions live in `databases.schema` (JSON); row
-- values live in `notes.properties` (JSON object keyed by column id). Limits
-- are in docs/contracts/notes-contract.md §10 and enforced in Rust.

CREATE TABLE databases (
    id           TEXT    PRIMARY KEY NOT NULL,
    host_note_id TEXT    NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    schema       TEXT    NOT NULL DEFAULT '[]',
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE INDEX idx_databases_host ON databases (host_note_id);

-- Hierarchy: NULL = top-level note. Deleting a parent deletes its children.
ALTER TABLE notes ADD COLUMN parent_id TEXT NULL REFERENCES notes (id) ON DELETE CASCADE;

-- Membership: NULL = ordinary page. Deleting a database unlinks its rows
-- (they stay as pages under their host).
ALTER TABLE notes ADD COLUMN database_id TEXT NULL REFERENCES databases (id) ON DELETE SET NULL;

-- Row values keyed by column id. Keys of columns that no longer exist are kept.
ALTER TABLE notes ADD COLUMN properties TEXT NOT NULL DEFAULT '{}';

CREATE INDEX idx_notes_parent ON notes (parent_id);
CREATE INDEX idx_notes_database ON notes (database_id);
