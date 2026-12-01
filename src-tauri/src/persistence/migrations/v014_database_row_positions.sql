-- v14: manual order of the rows of each database. Never edit once released.
-- `row_position` orders the rows of one database (`database_id`), lower first;
-- ties fall back to creation order (`created_at`, then `id`). It is meaningless
-- for notes that are not database rows (they keep the default `0`), and it is
-- separate from `position` (the sidebar order of top-level notes, v9).
-- Writers append a new or moved-in row at `MAX(row_position) + 1` of its
-- database. Reordering renumbers the rows of that database `0..n` and changes
-- neither `version` nor `updated_at`.

ALTER TABLE notes ADD COLUMN row_position INTEGER NOT NULL DEFAULT 0;

-- Keep today's visible order: number the rows of every database `0..n` from
-- their creation order (`created_at ASC, id ASC`).
UPDATE notes SET row_position = (
    SELECT COUNT(*) FROM notes AS earlier
    WHERE earlier.database_id = notes.database_id
      AND (earlier.created_at < notes.created_at
           OR (earlier.created_at = notes.created_at AND earlier.id < notes.id))
)
WHERE database_id IS NOT NULL;

CREATE INDEX idx_notes_database_row_position ON notes (database_id, row_position);
