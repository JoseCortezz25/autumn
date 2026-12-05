-- The image URI scheme moved from `notacion-image://` to `autumn-image://`.
-- Notes keep the scheme inside their Markdown, so every note that still points
-- at the old scheme is rewritten once. `version` goes up because the content
-- changed: a client holding the previous version must re-read before writing
-- (optimistic concurrency, contract §6). `updated_at` is left untouched so a
-- rename does not reorder the user's recently edited notes.
UPDATE notes
SET content = replace(content, 'notacion-image://', 'autumn-image://'),
    version = version + 1
WHERE instr(content, 'notacion-image://') > 0;
