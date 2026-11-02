-- v8: background transcription jobs of meeting recordings. Never edit once released.
-- One row per meeting that was asked to be transcribed. Segments live in
-- `meeting_segments` (v5); a job that does not finish leaves none behind.

CREATE TABLE transcription_jobs (
    meeting_id   TEXT    PRIMARY KEY NOT NULL REFERENCES meetings (id) ON DELETE CASCADE,
    state        TEXT    NOT NULL CHECK (state IN (
                     'queued', 'preparing_model', 'downloading_model', 'loading_model',
                     'transcribing', 'done', 'failed', 'cancelled')),
    progress     INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    bytes_done   INTEGER NOT NULL DEFAULT 0 CHECK (bytes_done >= 0),
    bytes_total  INTEGER NULL CHECK (bytes_total IS NULL OR bytes_total >= 0),
    model_id     TEXT    NULL CHECK (model_id IS NULL OR length(model_id) BETWEEN 1 AND 40),
    language     TEXT    NULL CHECK (language IS NULL OR length(language) BETWEEN 1 AND 16),
    error_code   TEXT    NULL CHECK (error_code IS NULL OR error_code IN (
                     'model_unavailable', 'download_failed', 'audio_unreadable',
                     'transcription_failed', 'storage_error', 'cancelled')),
    requested_at INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE INDEX idx_transcription_jobs_queue ON transcription_jobs (state, requested_at);
