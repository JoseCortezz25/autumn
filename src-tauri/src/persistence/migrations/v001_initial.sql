-- v1: initial schema. Never edit once released; add a new migration instead.
-- CHECK constraints are a backstop for every writer (app and the future MCP
-- process); the authoritative limits live in docs/contracts/notes-contract.md.

CREATE TABLE groups (
    id          TEXT    PRIMARY KEY NOT NULL,
    name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    position    INTEGER NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);

CREATE UNIQUE INDEX idx_groups_name_nocase ON groups (name COLLATE NOCASE);
CREATE INDEX idx_groups_position ON groups (position);

CREATE TABLE notes (
    id          TEXT    PRIMARY KEY NOT NULL,
    title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    content     TEXT    NOT NULL DEFAULT '' CHECK (length(CAST(content AS BLOB)) <= 1048576),
    group_id    TEXT    NULL REFERENCES groups (id) ON DELETE SET NULL,
    version     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);

CREATE INDEX idx_notes_updated ON notes (updated_at DESC);
CREATE INDEX idx_notes_group_updated ON notes (group_id, updated_at DESC);

CREATE TABLE images (
    id          TEXT    PRIMARY KEY NOT NULL,
    note_id     TEXT    NULL REFERENCES notes (id) ON DELETE SET NULL,
    mime        TEXT    NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp')),
    bytes       BLOB    NOT NULL,
    size        INTEGER NOT NULL CHECK (size > 0 AND size <= 10485760),
    created_at  INTEGER NOT NULL
);

CREATE INDEX idx_images_note ON images (note_id);

CREATE TABLE settings (
    key         TEXT    PRIMARY KEY NOT NULL,
    value       TEXT    NOT NULL
);
