-- v15: meetings become blocks inside ordinary notes. Never edit once released.
-- There is one kind of note again: `notes.kind` (v7) and its trigger go away.
-- A meeting is hosted by a note (`meetings.note_id`, required for every new or
-- updated row), a note can host any number of meetings, and a meeting is shown
-- in its host by a marker line `<!-- meeting: <meeting-id> -->` (contract §14).
-- The meeting row is the source of truth: it owns its title, its own notes (the
-- "mini notes", Markdown, at most 262144 bytes) and its transcript.
--
-- The Rust step that runs after this SQL, in the same transaction, puts a
-- marker at the top of every host note (see `embed_meeting_blocks`).

-- The v7 trigger reads `notes.kind`, so it must go before the column.
DROP TRIGGER IF EXISTS meetings_note_deleted;

ALTER TABLE notes DROP COLUMN kind;

-- The meeting's own title: until now the title of its note was shown.
UPDATE meetings
   SET title = (SELECT n.title FROM notes AS n WHERE n.id = meetings.note_id)
 WHERE note_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM notes AS n WHERE n.id = meetings.note_id);

-- The meeting's own notes and the revision that guards them. They have their
-- own version because the recording controls bump `version` while recording.
ALTER TABLE meetings ADD COLUMN notes TEXT NOT NULL DEFAULT ''
    CHECK (length(CAST(notes AS BLOB)) <= 262144);
ALTER TABLE meetings ADD COLUMN notes_version INTEGER NOT NULL DEFAULT 1
    CHECK (notes_version >= 1);

-- Deleting a note deletes every meeting it hosts, whatever the note is; the
-- meetings' segments and transcription jobs follow through their cascades.
-- BEFORE, so the `ON DELETE SET NULL` of `meetings.note_id` never runs.
CREATE TRIGGER meetings_host_note_deleted BEFORE DELETE ON notes
BEGIN
    DELETE FROM meetings WHERE note_id = old.id;
END;

-- A meeting always has a host note. Rows left without one by earlier versions
-- (their note was deleted before v7) are kept as they are and never read.
CREATE TRIGGER meetings_host_note_required_on_insert BEFORE INSERT ON meetings
WHEN new.note_id IS NULL
BEGIN
    SELECT RAISE(ABORT, 'A meeting needs a host note.');
END;

CREATE TRIGGER meetings_host_note_required_on_update BEFORE UPDATE OF note_id ON meetings
WHEN new.note_id IS NULL
BEGIN
    SELECT RAISE(ABORT, 'A meeting needs a host note.');
END;
