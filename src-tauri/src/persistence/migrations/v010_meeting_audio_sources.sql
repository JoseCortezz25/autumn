-- v10: meetings record two audio sources. Never edit once released.
-- The microphone ("You") stays in `recording_file`; system audio ("Others") is a
-- second WAV in `system_recording_file` (`<meeting-id>-system.wav`), NULL when it
-- was not recorded (legacy meetings, or system capture was unavailable). Each
-- source has its own mute flag. Transcript segments carry the source they came
-- from; every existing segment came from the single (microphone) recording.

ALTER TABLE meetings RENAME COLUMN is_muted TO is_microphone_muted;

ALTER TABLE meetings ADD COLUMN is_system_muted INTEGER NOT NULL DEFAULT 0
    CHECK (is_system_muted IN (0, 1));

ALTER TABLE meetings ADD COLUMN system_recording_file TEXT NULL
    CHECK (system_recording_file IS NULL OR length(system_recording_file) BETWEEN 1 AND 128);

ALTER TABLE meeting_segments ADD COLUMN source TEXT NOT NULL DEFAULT 'microphone'
    CHECK (source IN ('microphone', 'system'));
