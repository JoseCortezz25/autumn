-- The database block fence moved from `notacion-database` to
-- `autumn-database`. The fence is part of note Markdown, so every note that
-- still uses the old info string is rewritten once. `version` goes up because
-- the content changed (optimistic concurrency, contract §6); `updated_at` is
-- left untouched so the recency order does not move.
UPDATE notes
SET content = replace(content, 'notacion-database', 'autumn-database'),
    version = version + 1
WHERE instr(content, 'notacion-database') > 0;
