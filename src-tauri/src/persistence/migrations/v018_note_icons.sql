-- v18: per-note vector icon and tint color. Never edit once released.
-- `icon` is a Phosphor icon slug (1-64 lowercase ASCII letters, digits, hyphens)
-- or NULL for the default note icon. `icon_color` is a closed palette name or
-- NULL (treated as `default`). Changing a note's icon is metadata: it never
-- changes `version` or `updated_at`. Existing notes start with NULL/NULL.

ALTER TABLE notes ADD COLUMN icon TEXT
    CHECK (icon IS NULL OR (length(icon) >= 1 AND length(icon) <= 64));

ALTER TABLE notes ADD COLUMN icon_color TEXT
    CHECK (
        icon_color IS NULL OR icon_color IN (
            'default', 'gray', 'orange', 'yellow', 'green',
            'teal', 'blue', 'purple', 'pink', 'red'
        )
    );
