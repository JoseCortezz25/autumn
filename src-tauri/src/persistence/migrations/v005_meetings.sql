-- v5: meetings and their transcript segments. Never edit once released.
-- Only `draft` is written in this version; `recording` and `ended` are reserved
-- for the audio capture slice. Segments stay empty until transcription exists.

CREATE TABLE meetings (
    id          TEXT    PRIMARY KEY NOT NULL,
    title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    status      TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'recording', 'ended')),
    started_at  INTEGER NULL,
    ended_at    INTEGER NULL,
    note_id     TEXT    NULL REFERENCES notes (id) ON DELETE SET NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    version     INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);

CREATE INDEX idx_meetings_created ON meetings (created_at DESC, id);
CREATE INDEX idx_meetings_note ON meetings (note_id);

CREATE TABLE meeting_segments (
    meeting_id  TEXT    NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    position    INTEGER NOT NULL CHECK (position >= 0),
    start_ms    INTEGER NOT NULL CHECK (start_ms >= 0),
    end_ms      INTEGER NOT NULL CHECK (end_ms >= start_ms),
    speaker     TEXT    NULL CHECK (speaker IS NULL OR length(speaker) BETWEEN 1 AND 80),
    text        TEXT    NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
    PRIMARY KEY (meeting_id, position)
);
