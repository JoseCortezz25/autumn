-- v7: meeting notes and recording controls. Never edit once released.
-- A meeting is a note of kind `meeting`; its `meetings` row keeps the recording
-- state. Pause is stored as `paused_at` on a `recording` row (the status CHECK
-- from v5 is kept). Elapsed time is `active_ms` (closed active segments) plus
-- `now - running_since` while the recording runs.

ALTER TABLE notes ADD COLUMN kind TEXT NOT NULL DEFAULT 'page'
    CHECK (kind IN ('page', 'meeting'));

UPDATE notes SET kind = 'meeting'
 WHERE id IN (SELECT note_id FROM meetings WHERE note_id IS NOT NULL);

ALTER TABLE meetings ADD COLUMN paused_at INTEGER NULL;
ALTER TABLE meetings ADD COLUMN active_ms INTEGER NOT NULL DEFAULT 0 CHECK (active_ms >= 0);
ALTER TABLE meetings ADD COLUMN running_since INTEGER NULL;
ALTER TABLE meetings ADD COLUMN is_muted INTEGER NOT NULL DEFAULT 0 CHECK (is_muted IN (0, 1));

-- A recording that was running when this migration runs started at started_at.
UPDATE meetings SET running_since = started_at WHERE status = 'recording';

-- A meeting note is its meeting: deleting the note deletes the meeting and its
-- segments (BEFORE, so the meeting's own note_id is still set while it is removed).
CREATE TRIGGER meetings_note_deleted BEFORE DELETE ON notes
WHEN old.kind = 'meeting'
BEGIN
    DELETE FROM meetings WHERE note_id = old.id;
END;
