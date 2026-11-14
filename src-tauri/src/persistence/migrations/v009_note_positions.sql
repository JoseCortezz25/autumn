-- v9: manual order of top-level notes inside each group. Never edit once released.
-- Lower `position` is listed first. Only top-level pages (`parent_id IS NULL AND
-- database_id IS NULL`) are ordered by it; child pages and database rows keep
-- their recency order and their value is not meaningful. Positions may be
-- negative (a new note goes to MIN - 1) and need not be contiguous.

ALTER TABLE notes ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

-- Keep today's visible order: number every group (and the ungrouped section)
-- from its current recency order (`updated_at DESC, id ASC`).
UPDATE notes SET position = (
    SELECT COUNT(*) FROM notes AS earlier
    WHERE earlier.group_id IS notes.group_id
      AND (earlier.updated_at > notes.updated_at
           OR (earlier.updated_at = notes.updated_at AND earlier.id < notes.id))
);

CREATE INDEX idx_notes_group_position ON notes (group_id, position);
