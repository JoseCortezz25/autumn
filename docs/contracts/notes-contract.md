# Notes Data Contract (v1)

Shared validation contract for every writer of `notacion.db`: the Tauri app
(Rust core, authoritative implementation in `src-tauri/src/features/*/domain.rs`)
and the MCP server (`mcp/`, TypeScript + `bun:sqlite`). **Both sides must
enforce every rule below before writing.** The SQLite `CHECK` constraints in
`src-tauri/src/persistence/migrations/v001_initial.sql` are a backstop, not a
substitute.

The numeric limits below are mirrored in `notes-contract.json`; tests on both
sides (`src-tauri/src/contract_tests.rs`, `mcp/test/contract.test.ts`) fail
when either implementation drifts from it. Update all three together.

## 1. Database

| Item              | Value                                                                    |
| ----------------- | ------------------------------------------------------------------------ |
| File              | `notacion.db` in the Tauri app-data directory (`com.alfonsochavarro.notacion`) |
| Schema version    | `PRAGMA user_version = 1`                                                |
| Journal mode      | WAL                                                                      |
| Busy timeout      | 5000 ms                                                                  |
| Foreign keys      | `PRAGMA foreign_keys = ON` on **every** connection                       |
| Schema owner      | The Rust core. Other processes never migrate the schema.                 |

The MCP process MUST read `PRAGMA user_version` at startup and refuse to run if
it differs from the version it was built for.

## 2. Identifiers & timestamps

- All ids (`notes.id`, `groups.id`, `images.id`) are lowercase hyphenated UUID
  v4 strings. Reject anything that does not parse as a UUID.
- Timestamps (`created_at`, `updated_at`) are Unix epoch **milliseconds** (INTEGER).

## 3. Notes

| Field        | Rule                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| `title`      | Trimmed; 1–200 Unicode characters; no control characters. Create defaults to `Untitled` when missing/blank. Update rejects blank titles. |
| `content`    | Markdown text; at most 1 048 576 bytes (UTF-8); no NUL characters. Untrusted when rendered. |
| `group_id`   | `NULL` (Ungrouped) or the id of an existing group.                                     |
| `version`    | Starts at `1`. Every title/content update MUST be `version = version + 1` guarded by `WHERE id = ? AND version = <expectedVersion>`. A mismatch is a `conflict`. Moving a note between groups does **not** change `version`. |
| `updated_at` | Set to "now" on every update and move. Lists are ordered by `updated_at DESC`.        |

Search: case-insensitive substring match on title or content (`LIKE` with `%`,
`_`, `\` escaped, `ESCAPE '\'`); query trimmed, at most 200 characters; at most
500 results. An empty query lists all notes.

## 4. Groups

| Field      | Rule                                                                                  |
| ---------- | ------------------------------------------------------------------------------------- |
| `name`     | Trimmed; 1–80 Unicode characters; no control characters; **unique case-insensitively** (Unicode lowercase comparison, not just SQLite `NOCASE`). |
| `position` | New groups get `MAX(position) + 1`. Reordering must supply every existing group id exactly once. |
| Count      | At most 500 groups.                                                                   |
| Nesting    | None (flat).                                                                          |
| Delete     | Notes of a deleted group become ungrouped (`ON DELETE SET NULL`). Notes are never deleted with their group. |

## 5. Images

| Field     | Rule                                                                                   |
| --------- | -------------------------------------------------------------------------------------- |
| `mime`    | One of `image/png`, `image/jpeg`, `image/gif`, `image/webp`. **SVG is not allowed.**   |
| `bytes`   | 1 byte – 10 MiB (10 485 760 bytes). The leading bytes MUST match the declared type's file signature (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, GIF `GIF87a`/`GIF89a`, WebP `RIFF????WEBP`). |
| `size`    | Equals `length(bytes)`.                                                                |
| `note_id` | `NULL` or an existing note id; becomes `NULL` if the note is deleted.                  |

Markdown references an image only as `notacion-image://<image-uuid>` (e.g.
`![alt](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)`). Writers must
never insert filesystem paths or remote URLs as a way to embed stored images.
Remote images are blocked by the app's CSP.

## 6. Settings

`settings(key TEXT PRIMARY KEY, value TEXT)`. Known keys:

| Key           | Values                    | Default  |
| ------------- | ------------------------- | -------- |
| `theme`       | `light`, `dark`, `system` | `system` |
| `editor_mode` | `toggle`, `live_only`     | `toggle` |

Both editor modes edit notes: `toggle` shows the Raw/Live switch, `live_only`
hides it and always edits with the live preview. Writers store only the values
above. The legacy value `view_only` (written by earlier builds) is read as
`live_only`. Other unknown values are treated as the default when read.

## 7. Errors

Public error codes (shared by Tauri commands and MCP tool results):
`validation_failed`, `not_found`, `conflict`, `permission_denied`,
`storage_error`, `internal_error`. Messages must never contain SQL, file paths,
or note content.

## 8. Change notification

Every mutation is a single transaction. The app detects commits from other
connections by polling `PRAGMA data_version` (~1 s) and refreshes its UI, so the
MCP process needs no extra signalling.
