-- v4: optimistic schema version per database. Every schema change (column
-- add/rename/type/options/delete/reorder and database rename) bumps it. Never
-- edit once released.

ALTER TABLE databases ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1;
