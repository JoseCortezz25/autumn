-- v2: note references (wiki-links). Never edit once released.
-- `title_key` is normalize(title) (docs/contracts/notes-contract.md §9.2): trim
-- then Unicode lowercase, which SQLite's ASCII-only lower() cannot compute, so
-- every writer sets it. The Rust core backfills it and `note_links` for
-- existing notes in the same transaction as this script.

ALTER TABLE notes ADD COLUMN title_key TEXT NOT NULL DEFAULT '';

-- Resolution: oldest note with the key (created_at ASC, id ASC).
CREATE INDEX idx_notes_title_key ON notes (title_key, created_at, id);

-- Targets are resolved at query time by joining target_key on notes.title_key,
-- so renames, creations and deletions never leave stale target ids behind.
CREATE TABLE note_links (
    source_note_id  TEXT    NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    position        INTEGER NOT NULL CHECK (position >= 0 AND position < 1000),
    target_title    TEXT    NOT NULL CHECK (length(target_title) BETWEEN 1 AND 200),
    target_key      TEXT    NOT NULL,
    alias           TEXT    NULL,
    PRIMARY KEY (source_note_id, position)
);

-- Backlinks and rename propagation look links up by key.
CREATE INDEX idx_note_links_target ON note_links (target_key, source_note_id);
