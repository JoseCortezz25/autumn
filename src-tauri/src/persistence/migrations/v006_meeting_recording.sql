-- v6: the recording file of a meeting. Stores only the file name, relative to
-- `<app-data>/recordings/`; never a full path. Never edit once released.

ALTER TABLE meetings ADD COLUMN recording_file TEXT NULL
    CHECK (recording_file IS NULL OR length(recording_file) BETWEEN 1 AND 128);
