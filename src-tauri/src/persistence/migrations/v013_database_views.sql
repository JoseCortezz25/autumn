-- v13: the table view of each database (hidden columns and sort), stored apart
-- from `schema` and guarded by its own `view_version`, so a view change never
-- conflicts with a schema change. Never edit once released.
-- `view` is a JSON object: `{"hiddenColumnIds": [<column id>...],
-- "sort": {"key": <column id> | "title" | "createdAt",
--          "direction": "ascending" | "descending"}}` (`sort` absent: creation
-- order). Readers drop ids of columns that no longer exist. Existing databases
-- start with the default view at version 1; no other value changes.

ALTER TABLE databases ADD COLUMN view TEXT NOT NULL DEFAULT '{}';
ALTER TABLE databases ADD COLUMN view_version INTEGER NOT NULL DEFAULT 1;
