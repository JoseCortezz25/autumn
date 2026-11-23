-- v12: notes pinned to the top of the sidebar. Never edit once released.
-- `pinned_at` is when the note was pinned (Unix epoch ms), `NULL` when it is not
-- pinned. Pinning is metadata: it never changes `version` or `updated_at`, and
-- pinning an already pinned note keeps its first `pinned_at`. The pin goes away
-- with its note. Existing notes start unpinned.

ALTER TABLE notes ADD COLUMN pinned_at INTEGER
    CHECK (pinned_at IS NULL OR pinned_at >= 0);
