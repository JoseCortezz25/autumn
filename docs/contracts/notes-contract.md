# Notes Data Contract (v12)

Shared validation contract for every writer of `autumn.db`: the Tauri app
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
| File              | `autumn.db` in the Tauri app-data directory (`com.alfonsochavarro.notacion`) |
| Schema version    | `PRAGMA user_version = 18`                                               |
| Journal mode      | WAL                                                                      |
| Busy timeout      | 5000 ms                                                                  |
| Foreign keys      | `PRAGMA foreign_keys = ON` on **every** connection                       |
| Schema owner      | The Rust core. Other processes never migrate the schema.                 |

The MCP process MUST read `PRAGMA user_version` at startup and refuse to run if
it differs from the version it was built for (a v1 to v17 database is refused; the
app migrates it to v18 on its next start).

Migrations: v1 (`v001_initial.sql`) creates the base schema. v2
(`v002_note_links.sql`) adds `notes.title_key` and the `note_links` index; the
Rust core then backfills both for every existing note **in the same
transaction** that sets `user_version = 2`. v3 (`v003_databases.sql`) adds the
`databases` table and the `notes.parent_id`, `notes.database_id` and
`notes.properties` columns (§10). v4 (`v004_database_schema_version.sql`) adds
`databases.schema_version` (§10.4). v5 (`v005_meetings.sql`) adds the `meetings`
table (a meeting owns one manual-notes note through `meetings.note_id`, created,
renamed and deleted in the same transaction as the meeting) and the
`meeting_segments` table (timed transcript lines, empty until transcription exists;
`text` 1–4000 characters, `speaker` 1–80 characters when set). v6
(`v006_meeting_recording.sql`) adds `meetings.recording_file`: the WAV file name
only (`<meeting-id>.wav`, 1–128 characters, relative to `<app-data>/recordings/`,
never a path). Status moves `draft` -> `recording` -> `ended`; a recording starts
only from `draft`, and a meeting that already has a `recording_file` cannot record
again. At startup, meetings still marked `recording` or paused are set to `ended`.

v7 (`v007_meeting_controls.sql`) adds `notes.kind` (`page` or `meeting`; gone in v15) and
the recording controls of `meetings`: `paused_at` (set while paused; a `recording`
row with `paused_at` is the `paused` state), `active_ms` (recorded milliseconds
excluding paused time), `running_since` (start of the running segment, `NULL`
while draft, paused or ended), and `is_muted` (0 or 1). A meeting is a note of kind
`meeting`: its title is the note's title, and deleting the note deletes the meeting
and its segments (a trigger). A recording cannot be deleted while it is recording
or paused. Elapsed time is `active_ms + (now - running_since)` while running.

v8 (`v008_transcription.sql`) adds `transcription_jobs`, one row per transcribed
meeting (`meeting_id` primary key, cascade on meeting delete): `state` (`queued`,
`preparing_model`, `downloading_model`, `loading_model`, `transcribing`, `done`,
`failed`, `cancelled`), `progress` (0–100), `bytes_done` and `bytes_total` (model
download), `model_id`, `language` (the detected code, set when done), `error_code`
(`model_unavailable`, `download_failed`, `audio_unreadable`, `transcription_failed`,
`storage_error`, `cancelled`), `requested_at` and `updated_at`. Segments are written
to `meeting_segments` (speaker `NULL`) in batches of 10, one transaction each, only
while the job is `transcribing`. Failed and cancelled jobs delete their segments; a
restarted job starts from zero, so partial output is never reused. Only Rust writes
these rows; the MCP process only reads them.

v9 (`v009_note_positions.sql`) adds `notes.position` (INTEGER, default 0) and the
index `(group_id, position)`, and backfills every group (and the ungrouped set)
`0..n` from its previous recency order (`updated_at DESC, id ASC`), so the visible
order does not change on upgrade. See §3.1.

v10 (`v010_meeting_audio_sources.sql`) records two audio sources per meeting. It
renames `meetings.is_muted` to `is_microphone_muted` and adds `is_system_muted`
(0 or 1) and `system_recording_file` (the system-audio WAV name only,
`<meeting-id>-system.wav`, 1–128 characters, `NULL` when system audio was not
recorded: every earlier meeting, or a recording whose system capture was
unavailable). `recording_file` stays the microphone track; a legacy single-file
recording is the microphone track. Both files share one timeline (same start, same
pauses, same length). `meeting_segments.source` (`microphone` or `system`, default
`microphone`, so every existing segment is a microphone line) tags each transcript
line with its track. The transcription worker transcribes each non-silent track on
its own, merges the lines by start time, and then writes them (still in batches of
10, only while the job is `transcribing`).

v11 (`v011_meeting_kind.sql`) adds `meetings.kind` (`in_person` or `virtual`,
default `virtual`, so every existing meeting keeps being a call). The kind is
chosen by the user and stored when the recording starts: a `virtual` meeting (a
call) records the microphone and system audio; an `in_person` meeting records the
microphone only and never opens the system capture, so its
`system_recording_file` stays `NULL`.

v12 (`v012_note_pins.sql`) adds `notes.pinned_at` (INTEGER, Unix epoch ms, `NULL`
when the note is not pinned, never negative). Every existing note starts unpinned;
no `version` or `updated_at` changes. See §3.2.

v13 (`v013_database_views.sql`) adds `databases.view` (TEXT, JSON object, default
`'{}'`) and `databases.view_version` (INTEGER, default `1`): the table view of each
database, stored apart from `schema` and guarded by its own version (§10.5). Every
existing database starts with the default view (no hidden column, creation order)
at view version 1; its `schema`, `schema_version` and `updated_at` do not change.

v14 (`v014_database_row_positions.sql`) adds `notes.row_position` (INTEGER, default
`0`) and the index `(database_id, row_position)`: the manual order of the rows of each
database (§10.5). The rows of every database are numbered `0..n` from their creation
order (`created_at ASC, id ASC`), so the visible order does not change on upgrade; no
`version` or `updated_at` changes. Notes that are not rows keep `0` (meaningless).

v15 (`v015_meeting_blocks.sql`, then a Rust step in the same transaction) makes
meetings blocks inside ordinary notes (§14). It drops the v7 trigger and
`notes.kind`: there is one kind of note. A meeting is **hosted** by a note
(`meetings.note_id`, required by triggers for every new or updated row) and a
note may host any number of meetings. `meetings.title` becomes the meeting's own
title (set from its note's title on upgrade). It adds `meetings.notes` (the
meeting's own Markdown notes, at most 262 144 bytes) and `meetings.notes_version`
(INTEGER ≥ 1, default 1), and a trigger that deletes every meeting a note hosts
when the note is deleted (segments and transcription jobs follow by cascade).
The Rust step puts a marker line `<!-- meeting: <id> -->` at the top of each
former meeting note, followed by a blank line and the old content (an empty
note becomes the marker alone; a note written with `\r\n` gets `\r\n`). A
meeting whose marker is already among the note's leading lines (marker or
blank lines at the very top) gets no second one; a note left unchanged keeps
its `version`. Otherwise the note's `version` is bumped and its link index
rewritten; its `updated_at` is
kept so the recency order does not move. A note whose content would exceed the
limit (§3) is left as it was; its meeting stays hosted and listed. Meetings
with no note (their note was deleted before v7) are kept with their transcript
and recordings and are never read. Recording state is not touched; the usual
startup step ends interrupted recordings.

v16 (`v016_image_uri_scheme.sql`) rewrites the image URI scheme stored in note
Markdown from `notacion-image://` to `autumn-image://` (§4). Every note that
still points at the old scheme gets its content rewritten and its `version`
bumped, so a client holding the previous version must re-read before writing;
`updated_at` is kept so the recency order does not move. Builds before v16 keep
working with their own scheme name only because the app also renames the
database file at startup (`notacion.db` -> `autumn.db`, see §1).

v17 (`v017_database_fence.sql`) rewrites the database block fence stored in note
Markdown from `notacion-database` to `autumn-database` (§10). Same rules: the
content of every note that still uses the old fence is rewritten and its
`version` bumped; `updated_at` is kept.

v18 (`v018_note_icons.sql`) adds `notes.icon` (TEXT, `NULL` or a 1–64 character
lowercase ASCII Phosphor icon slug) and `notes.icon_color` (TEXT, `NULL` or a
color from the closed note-icon palette). Existing notes start with `NULL`/`NULL`;
no `version` or `updated_at` changes. See §3.3.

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
| `version`    | Starts at `1`. Every title/content update MUST be `version = version + 1` guarded by `WHERE id = ? AND version = <expectedVersion>`. A mismatch is a `conflict`. Moving a note between groups does **not** change `version`. Database row moves, unlinks and property updates DO bump it (§10). A page marker rewrite of a parent (§13) bumps the parent's `version`. |
| `updated_at` | Set to "now" on every content/title update and every group or parent move. **Not** changed by a reorder (§3.1). Flat lists, search results and child pages are ordered by `updated_at DESC, id ASC`; database rows are listed in their manual order (§10.5). |
| `position`   | Manual order of the top-level notes of one group (§3.1). Lower first; may be negative; need not be contiguous. Meaningless for child pages (they keep the recency order) and database rows (they use `row_position`, §10.5). |
| `row_position` | Manual order of the rows of one database (§10.5). Lower first; ties by creation order. Meaningless for notes that are not rows. |
| `title_key`  | Always `normalize(title)` (§9.2). Every writer sets it on create and on every title change. |
| `parent_id`  | `NULL` (top-level) or the id of the host note. Self-reference, `ON DELETE CASCADE`. |
| `database_id`| `NULL` (ordinary page) or the id of the database this note is a row of. `ON DELETE SET NULL`. Set together with `parent_id` (§10). |
| `properties` | JSON object keyed by column id (§10.3). Always an object; `'{}'` by default. |
| `pinned_at`  | `NULL` (not pinned) or when the note was pinned (Unix ms, ≥ 0). Metadata: see §3.2. |
| `icon`       | `NULL` (default icon) or a lowercase ASCII icon slug (`[a-z0-9-]`, 1–64 chars). Metadata: see §3.3. |
| `icon_color` | `NULL` (default color) or one of `default`, `gray`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `red`. Metadata: see §3.3. |

### 3.1 Manual order

The *top-level notes* of a group are the notes with that `group_id` (or `NULL`
for Ungrouped), `parent_id IS NULL` and `database_id IS NULL`. The sidebar lists
them by `position ASC, updated_at DESC, id ASC`.

- **Create**: every writer inserts a note at `MIN(position) - 1` over the
  top-level notes of its group (`0` when there are none), so a new note is listed
  first. Database rows may keep the default `0`.
- **Move to another group** (`move_note_to_group`): the note gets
  `MIN(position) - 1` of the target group (listed first).
- **Make top-level** (`move_note_to_parent` with `parentId = null`): the page
  gets `MIN(position) - 1` of its group.
- **Edit**: title/content updates never change `position`.
- **Reorder** (`reorder_note { noteId, anchorNoteId, placement: before|after }`,
  app only): both notes must be top-level and distinct. In one transaction the
  note adopts the anchor's `group_id`, is placed before/after the anchor, and the
  top-level notes of that group are renumbered `0..n`. A reorder changes neither
  `version` nor `updated_at`.

### 3.2 Pins

Any note (page, meeting, child page or database row) can be pinned to the top of
the app's sidebar. The app lists pinned notes by `pinned_at ASC, id ASC`, so a new
pin goes last and the list stays stable.

- **Pin** (`pin_note { noteId }`, app and MCP): in one transaction, sets
  `pinned_at` to "now" when it is `NULL`. Pinning an already pinned note keeps its
  first `pinned_at`, so the call is idempotent.
- **Unpin** (`unpin_note { noteId }`, app and MCP): in one transaction, sets
  `pinned_at = NULL`. Unpinning a note that is not pinned changes nothing.
- Both validate the id (UUID, `validation_failed`) and fail with `not_found` when
  the note does not exist. Both return the note.
- Pinning is metadata, not an edit: neither changes `version` or `updated_at`, so
  it never causes a `conflict` for a writer holding the previous `version`, and it
  does not change any recency order. Title/content updates and moves keep the pin.
- Deleting a note deletes its pin with it. List and read results (`list_notes`,
  `search_notes`, `get_note`) include `pinnedAt` (`null` when not pinned).

### 3.3 Note icons

Every note carries an optional vector icon (`icon`) and tint color (`icon_color`).

- **`icon`**: `NULL` (renders the default note icon) or a 1–64 character ASCII
  slug of lowercase letters, digits and single hyphens (`[a-z0-9]`, starting and
  ending with `[a-z0-9]`, no `--`). Readers treat an unknown stored slug as the
  default icon rather than failing.
- **`icon_color`**: `NULL` (reads as `default`) or one of the closed set
  `default`, `gray`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`,
  `pink`, `red`.
- **Create**: When a note or database row is created without an explicit `icon`,
  the writer assigns a random slug from `defaultRandomIcons` and (when
  `iconColor` is omitted) a random vibrant color from `randomIconColors`
  (`notes-contract.json`). Explicit `icon` / `iconColor` values are validated and
  stored. Duplicating a database row copies its source's `icon` and `icon_color`.
- **Set icon** (`set_note_icon { noteId, icon, iconColor }`, app and MCP): in one
  transaction, validates `noteId` (UUID), `icon`, and `iconColor`, fails with
  `not_found` when the note does not exist, updates both columns, and returns the
  note. Passing `icon: null, iconColor: null` resets the note to the default icon.
- Changing a note's icon is metadata, not an edit: it never changes `version` or
  `updated_at`, so it never causes a `conflict` for a writer holding the previous
  `version` and does not disturb recency order.
- List, read, title, backlink and row results (`list_notes`, `search_notes`,
  `get_note`, `list_note_titles`, `get_backlinks`, `list_database_rows`, and
  the app's `get_note_graph`) include `icon` and `iconColor` (`null` when unset).

Search: case-insensitive substring match on title or content (`LIKE` with `%`,
`_`, `\` escaped, `ESCAPE '\'`); query trimmed, at most 200 characters; at most
500 results. An empty query lists all notes. A result's snippet (MCP
`search_notes`) leaves out the fence lines of column layouts (§11); a note
matched only by a fence line has no snippet.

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

Markdown references an image only as `autumn-image://<image-uuid>` (e.g.
`![alt](autumn-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)`). Writers must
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

## 9. Note references (wiki-links)

Notes reference each other with Obsidian-style links. The grammar below is
implemented three times (Rust core `src-tauri/src/features/notes/links.rs`,
MCP `mcp/src/features/notes/note-links.ts`, editor
`src/features/notes/model/wikilink.ts`); all three are tested against the same
vectors in `wikilink-vectors.json`. Change the grammar only together with the
vectors and all three implementations.

### 9.1 Grammar

- A link is `[[target]]` or `[[target|alias]]` on a single line.
- The text between `[[` and the **first** following `]]` (the *inner text*)
  must not contain `[` or `]`; otherwise there is no link at that `[[` and
  scanning resumes one character later (so `[[[A]]]` contains the link `[[A]]`).
- The inner text splits at its **first** `|`: before it is the target, after it
  the alias. Both are trimmed (Unicode `White_Space`). A blank alias is no alias.
- The trimmed target must be 1–200 characters (Unicode scalar values) with no
  control characters; otherwise it is not a link.
- `![[target]]` (embed syntax) counts as a link; the `!` is ordinary text.
- `[[target#heading]]` has no special meaning: the whole text is the target.
- Not links:
  - anything inside a **fenced code block**: a line indented 0–3 spaces that
    starts with at least three backticks or tildes opens a fence (a backtick
    fence's info string cannot contain a backtick); it closes at a line indented
    0–3 spaces with at least as many of the **same** character and nothing but
    spaces/tabs after them. An unclosed fence runs to the end of the note. A
    trailing `\r` is ignored when recognizing fence lines. Indented code
    blocks, and fences inside block quotes or deeply nested lists, are **not**
    recognized (they are scanned as text).
  - anything inside an **inline code span** on the same line: a run of N
    backticks opens a span that closes at the next run of exactly N backticks
    on that line; without one the run is literal text.
  - a `[` or backtick preceded by a backslash: `\` followed by any ASCII
    punctuation character escapes it.
- The fence lines of column layouts (§11) are ordinary text to this grammar:
  a link inside a column is a link.
- Scanning is left to right; a link or code span consumes its text.

### 9.2 Normalization and resolution

- `normalize(text)` = trim (Unicode `White_Space`) then Unicode lowercase (Rust
  `str::to_lowercase`, JS `toLowerCase`). No case folding beyond that (`ß`
  stays `ß`), no Unicode normalization (NFC/NFD), inner whitespace kept.
- A link's key is `normalize(target)`; a note's key is `notes.title_key`.
- **Resolution**: a link resolves to the note whose `title_key` equals the
  link's key, choosing the **oldest** one when several notes share it
  (`ORDER BY created_at ASC, id ASC LIMIT 1`). Editing a note never changes
  which note a link resolves to; only creating, renaming, or deleting notes
  does. When several notes share the key the link is *ambiguous*; the UI marks
  it but still opens the oldest note.
- A link whose key matches no note is *unresolved* (a "ghost"); it is allowed
  and starts resolving as soon as a note with that title exists.
- A title containing `[`, `]` or `|` can never be a link target.

### 9.3 Link index (`note_links`)

| Column            | Rule                                                                 |
| ----------------- | -------------------------------------------------------------------- |
| `source_note_id`  | Note containing the link; `ON DELETE CASCADE`.                       |
| `position`        | 0-based order of the link in the source (primary key with the source). |
| `target_title`    | The trimmed target as written.                                       |
| `target_key`      | `normalize(target)`.                                                 |
| `alias`           | Trimmed alias or `NULL`.                                             |

- Targets are **resolved at query time** (join on `notes.title_key`); the
  index stores no target note id, so creating, renaming or deleting notes never
  leaves stale references.
- Every write that sets a note's content (create, update, append, rename
  propagation) replaces that note's rows **in the same transaction**: delete the
  source's rows, insert one row per link in document order.
- At most **1000** links per note are indexed (the first 1000); content with
  more links is still saved unchanged.

### 9.4 Rename propagation

When an update changes a note's key (`normalize(old title) ≠ normalize(new
title)`), in the **same transaction** as the update:

1. Propagate only if the renamed note was the resolution of the old key before
   the update **and** is the resolution of the new key after it, and the new
   title contains no `[`, `]` or `|`. (Otherwise the rewritten links would point
   at a different note; nothing is rewritten.)
2. For every **other** note with an indexed link whose key is the old key,
   replace the target text of each such link (outside code, §9.1) with the new
   title, keeping `[[`, the `|alias` part and `]]` byte-for-byte. A note's own
   content is never rewritten by the server.
3. Each rewritten note gets `version = version + 1`, `updated_at = now`, and a
   re-built index, so open editors and agents holding the old version get the
   normal `conflict`. A note whose rewritten content would exceed the content
   limit is left unchanged.

A title change that only changes case or surrounding whitespace keeps the key
and rewrites nothing.

### 9.5 Backlinks and graph

- **Backlinks** of note N: notes (other than N) with an indexed link whose key
  equals N's key, **if N is that key's resolution**; newest updated first. Each
  carries a snippet of the source around its first such link: up to 60
  characters before and 80 after, whitespace collapsed, `…` where truncated,
  with the fence lines of column layouts (§11) left out.
- **Graph**: every note is a node; every distinct (source, key) pair is an edge
  to the resolved note, or to a ghost node (one per unresolved key, labelled by
  the first target text seen) when unresolved. Self-links are ignored.

## 10. Databases (inside notes)

A database is hosted by a note and its rows are child notes of that host.

### 10.1 Hierarchy and membership

- `notes.parent_id` is the host of the hierarchy. Deleting a parent deletes its children.
- A `databases` row (`host_note_id`, `ON DELETE CASCADE`) is hosted by one note.
- A row is a note with `database_id` set **and** `parent_id` equal to the database's
  host. Both columns are written in one transaction.
- Unlink: `database_id = NULL`; the note stays a child of the host as an ordinary page
  and keeps its `properties`.
- Delete database: its rows become ordinary pages (`ON DELETE SET NULL`); rows are not deleted.
- Move row to another database: reparented to the target's host, `properties` kept.
  Moving a note into itself or one of its descendants is `validation_failed`.
- Ordinary child pages of a row (`database_id IS NULL`) are reparented to the row's
  previous parent on move and on unlink. Database rows hosted by the row stay under it.
- Move ordinary page to parent (`move_note_to_parent`): sets `parent_id` to an existing
  note or to `null` (top level). A database row is refused (rows move through §10.1
  commands). A parent that would create a cycle, including the note itself, is refused.
  The call is guarded by `expectedVersion`, bumps `version`, and sets `updated_at`.
  Creating a page with `parentId` (`create_note`) follows the same parent rules.
- Creating, moving and deleting an ordinary page also keeps its parent's page
  marker in sync, in the same transaction (§13).

### 10.2 Database and column rules

| Item               | Rule                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| Database `name`    | Trimmed; 1–80 characters; no control characters.                                      |
| Databases per host | At most 20.                                                                           |
| Columns            | At most 50 per database. Each column has an `id` (UUID), `name` (trimmed, 1–80 characters, no control characters), `type`, and `options` (select only). |
| Column `type`      | Closed set for writers: `text`, `number`, `select`, `checkbox`, `date`, `url`, `email`, `phone`, `created_time`, `last_edited_time`. |
| Unknown stored type | A `type` outside that set (written by a newer build) is read as an **unsupported** column, never an error: it is listed with its stored type name, its cells are read-only (writes are `validation_failed`), its values are never reported in `invalidColumnIds`, and any schema change writes its type name and options back unchanged. A writer can still change it to a known type. |
| Select `options`   | At most 50 per column; each trimmed, non-empty, at most 80 characters, unique within the column. Only `select` columns carry options. |
| Option colors      | Every select option has a color from the closed set `default`, `gray`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `red` (any other caller value is `validation_failed`). Stored as `optionColors` (option name to color) beside the plain `options` name list in the column; an option without an entry, or with a color this build does not know, reads as `default`. Readers return the color of every option as `optionColors`. Replacing the options keeps the color of every option whose name is still listed unless the caller sends a new one; a new option without a color is `default`. Creating a select column (with a new database, or added later) and changing a column to `select` take the same optional `optionColors` beside `options`; every key must name one of those options, and colors without select options are `validation_failed`. The app UI sends a color for every option it creates (a rotation over every color but `default`); MCP callers may omit them. |
| Renaming an option | `rename_database_select_option` renames one option (keeping its color and position) and, in the same transaction, sets every row of the database whose value is the old name to the new name (bumping each such row's `version`). The new name follows the option rules above and must not be another option's name; an unknown old name is `not_found`. |
| `schema` (storage) | JSON array of columns in `databases.schema`. The table view is **not** part of it (§10.5). |
| Column identity    | The stable column `id`. Renaming a column never touches its values.                   |
| Database from a table | App only (`create_database_from_table`, granted to the `main` window; no MCP tool): the database, one `text` column per name and its rows (title and text values, in order) are created in one transaction under the rules above; at most 1000 rows; a row may not have more values than there are columns; an empty value stores no key; a blank title becomes the default title. |
| Schema changes     | Add (last, or at `position`: an index from 0 to the column count; anything else is `validation_failed`), rename, change type or options, delete, reorder (permutation of all ids), and rename the database. Each is one transaction and never refused because of existing row values. Deleting a column or removing a select option never deletes stored values; renaming a select option is the only change that rewrites them (above). Non-select columns carry no options. |

### 10.3 Row property values

`notes.properties` maps column id to value. A patch sets a column (validated against
the column's type) or clears it with `null`. Keys that are not columns of the row's
current database are rejected in a patch. Stored keys of columns that no longer exist
are never deleted and reappear if the row returns to a database that has the column.

A stored value that does not fit the column's current type (or a select value that is
not an option) is **not matching**: it is kept raw in `properties`, reported as
`invalidColumnIds` on the row, and shown as an empty cell. It becomes visible again
when it fits again. No schema change deletes it, and only renaming a select option
rewrites it (to the new name).

| Type               | Value                                                  |
| ------------------ | ------------------------------------------------------ |
| `text`             | JSON string, at most 1000 characters.                  |
| `number`           | Finite JSON number.                                    |
| `checkbox`         | JSON boolean.                                          |
| `select`           | One of the column's `options`.                         |
| `date`             | `YYYY-MM-DD` that is a real calendar date.             |
| `url`              | JSON string, at most 1000 characters: `http://` or `https://` (scheme in any case), then a non-empty host part (the text before the first `/`, `?` or `#`). |
| `email`            | JSON string, at most 1000 characters: exactly one `@`, a non-empty local part, and a domain with at least one `.` and no empty label (`a@b.co`, not `a@b`, `a@.co` or `a@b..co`). |
| `phone`            | JSON string, at most 1000 characters, of ASCII digits, `+`, `-`, `(`, `)`, `.` and spaces only, with at least one digit. |
| `created_time`     | Computed: the row note's `created_at`. Never stored.   |
| `last_edited_time` | Computed: the row note's `updated_at`. Never stored.   |

`url` and `email` values contain no white space (Unicode `White_Space`) and no
control characters. `url`, `email`, `phone` and `text` are all strings, so switching a
column between them never loses a value; a value that does not fit the new format is
reported as not matching until it fits again.

A patch that sets **or clears** a `created_time`, `last_edited_time` or unsupported
column is `validation_failed`. A value stored under such a column (left over from a
type change) is kept, ignored, and never reported in `invalidColumnIds`.

### 10.4 Versioning

Every schema change (§10.2) is guarded by `expectedSchemaVersion`
(`WHERE id = ? AND schema_version = ?`), and bumps `databases.schema_version` by
exactly one, starting at `1` for a new database. A stale value is `conflict`.

Row creation starts at `version = 1`; a row created without a title (or with a blank
one) is titled `Untitled` (§3). Row property updates, moves, unlinks and row renames
are guarded by `expectedVersion` (`WHERE id = ? AND version = ?`), bump `version`, and
set `updated_at`. Reparenting ordinary children changes neither their `version` nor
their `updated_at`.

A row rename (app command `rename_database_row`) writes the title only: the title
rules of §3 apply, the content and its link index are never written, rename
propagation (§9.4) runs as for any title change, and a note that is not a row is
`validation_failed`. Writers without that command rename a row like any note.

The table view (§10.5) is guarded by `expectedViewVersion`
(`WHERE id = ? AND view_version = ?`) and bumps `databases.view_version` by exactly
one. View changes and schema changes never conflict with each other: a view change
never touches `schema`, `schema_version` or `updated_at`, and a schema change never
touches `view` or `view_version`.

### 10.5 Row order and table view

**Row order.** Rows are listed in their manual order: `row_position` ascending, then
`created_at` ascending, then `id` ascending. Editing a row (values, title, content)
never moves it. Both the app and the MCP server list rows in this order.

- **Create** (`create_database_row`, app and MCP): the row goes last
  (`MAX(row_position) + 1` of its database, `0` when it is the first). The app may pass
  `anchor: { noteId, placement: before|after }`, a row of the same database: the new
  row is placed next to it and the database is renumbered `0..n`, in the same
  transaction; an anchor that is not a row of the database is `not_found` and nothing
  is written. A database created from a table numbers its rows `0..n` in table order.
- **Move to another database** (`move_row_to_database`): the row goes last in the
  target. **Unlink** leaves `row_position` as it is (meaningless on a page).
- **Reorder** (`reorder_database_row { databaseId, noteId, expectedVersion, anchor:
  { noteId, placement } }` in the app; flat `anchorNoteId` + `placement` in the MCP
  tool): both notes must be distinct rows of `databaseId`. In one transaction the row
  is placed before/after the anchor and the rows of the database are renumbered
  `0..n`. Guarded by `expectedVersion`: a stale version, or a row no longer in
  `databaseId`, is `conflict`; a missing row or anchor is `not_found`; the row as its
  own anchor is `validation_failed`. A reorder changes neither `version` nor
  `updated_at` (ordering is not an edit).
- **Duplicate** (`duplicate_database_rows { databaseId, noteIds }`, app only): 1 to 500
  distinct row ids. In one transaction each row is copied (same title, content and
  `properties`, its link index rebuilt; a new id, `version = 1`, `created_at` and
  `updated_at` "now", not pinned, no child pages) and placed right after its source.
  A missing row is `not_found`, a note that is not a row of `databaseId` is
  `conflict`; either way nothing is written. Returns the copies in request order.
- **Bulk delete** (`delete_database_rows { databaseId, noteIds }`, app only): 1 to 500
  distinct row ids, deleted permanently in one transaction (with their child pages,
  like `delete_note`). Ids that no longer exist are skipped; a note that is not a row
  of `databaseId` is `conflict` and nothing is deleted; a meeting that is recording or
  paused and hosted by any note the call would delete (a row or one of its descendant
  pages) refuses the whole call (`validation_failed`). Returns `deletedNoteIds`.
- When the table view has a `sort` (below), the app shows that sort and offers no
  manual reorder; the manual order is kept and reappears when the sort is removed.


**Table view.** `databases.view` is a JSON object, presentation only:

| Field             | Value                                                                 |
| ----------------- | --------------------------------------------------------------------- |
| `hiddenColumnIds` | Ids of columns hidden in the table. Unique ids of existing columns, at most 50. Hiding never changes a column or its values; the title column is always shown. |
| `sort`            | Absent or `null`: the manual order. Otherwise `{ "key", "direction" }`: `key` is a column id, `title` or `createdAt`; `direction` is `ascending` or `descending`. |
| `columnWidths`    | Absent or `{}`: every column at its default width. Otherwise an object from `title` (the title column) or a column id to a whole width in CSS pixels, 100–1200, at most 51 entries. App-only presentation (the MCP server reads the view but does not return or write widths). |

The app sorts the loaded rows itself (every row is loaded): empty values go last in
both directions and ties keep the manual order; select values sort by option order,
checkboxes unchecked first, `created_time` / `last_edited_time` by the row timestamps.

Readers decode the view leniently: an unreadable view or entry is dropped (never an
error), and ids of columns that no longer exist are removed (a sort on a deleted
column falls back to the manual order). The stored view is rewritten only by a view
change. A view change (app command `update_database_view`, which replaces the whole
view) rejects an id that is not a column of the database with `validation_failed`,
checked in the same transaction as the write.

The MCP server returns `view` and `viewVersion` with `get_database` and
`list_database_rows` (and every tool result that carries a database) and never writes
them: it has no view tool, and its schema changes keep the stored view.

## 11. Column layouts (note Markdown)

A note can lay blocks out side by side in **2–5 columns**, written as Pandoc
fenced divs. This is a rendering convention of `content`, not a write rule:
writers store any Markdown, and text that is not a valid layout is ordinary
Markdown. The app writes exactly:

```
:::: columns
::: column
Left text
:::
::: column
Right text
:::
::::
```

- **Fences.** A fence is a line that starts with 3 or more colons (no
  indentation). Read leniently: the layout opens with `columns` or
  `{.columns}`, each column with `column`, `{.column}` or
  `{.column width="40%"}` (Pandoc's width attribute; quoted or not; a
  percentage, at most 100), spaces optional after the colons and inside the
  braces; any fence of only colons closes. Blank lines may separate the fences.
  A layout must start a top-level block (a paragraph line cannot continue into
  it), and every fence line is kept as written when the layout is not edited.
- **Columns.** A column holds any top-level Markdown block (paragraphs,
  headings, lists, quotes, callouts, code, images, tables, `[TOC]`, database
  embeds…) and ends at the first fence line that is not inside fenced code,
  indented code or an HTML block. A fence line that opens anything (another
  `column` or `columns`, another class or attribute) makes the whole thing
  text: layouts never nest and live only at the top level (not in quotes or
  lists). Fewer than 2 or more than 5 columns, an unclosed column or layout,
  or a width that is not a percentage also leave it as text.
- **Widths.** Columns share the width equally; a column with `width` takes
  that percentage and the others share the rest.
- **Consumers.** Wiki-links inside columns are indexed like any other (§9).
  Backlink and search snippets leave fence lines out (§3, §9.5): a fence line
  is a line of 3 or more colons alone, or followed by `columns`, `column`, or
  the attribute forms above. `.md` export writes the content as stored; PDF
  export lays the columns out side by side with their widths.

## 12. Table widths and style (note Markdown)

A GFM table can carry its column widths (§12.1) and its style (§12.2) as HTML
comments on the lines right above it, with no blank line between them or
before the table: at most one of each, in either order. These are rendering
conventions of `content`, not write rules: writers store any Markdown.

### 12.1 Column widths

The app writes:

```
<!-- table-widths: 160 auto 120 -->
| Name | Status | Notes |
| --- | --- | --- |
```

- **Syntax.** `<!--`, optional spaces, `table-widths:`, one token per column
  separated by spaces, optional spaces, `-->`, alone on its line and starting
  it. A token is a width in CSS pixels (a whole number from 1 to 9999) or
  `auto`. Extra tokens are ignored; missing ones are `auto`. Anything else
  (another token, no tokens, an indented comment, a blank line or no table
  right below) is an ordinary HTML comment.
- **Writers.** Keep the line with its table (moving, copying or deleting the
  table moves, copies or deletes the line). The app removes the line when
  every column is `auto` and writes it anew only when the widths change.
- **Consumers.** The block editor uses the widths and never shows the line;
  Raw shows it as text. `.md` export writes the content as stored; PDF export
  never prints the line and gives the table's columns the widths as relative
  weights. GitHub and other Markdown renderers hide the comment.

### 12.2 Style: header row, header column, tints

```
<!-- table-style: header-row=off header-column=on row-colors=2:blue,4:red column-colors=0:gray -->
<!-- table-widths: 160 auto 120 -->
| Name | Status | Notes |
| --- | --- | --- |
```

- **Syntax.** `<!--`, optional spaces, `table-style:`, then one or more
  settings separated by spaces, optional spaces, `-->`, alone on its line and
  starting it. Settings, each at most once, in any order:
  `header-row=on|off`, `header-column=on|off`, `row-colors=<tints>`,
  `column-colors=<tints>`. `<tints>` is a comma-separated list of
  `index:color`, each index at most once: an index is a row or column of the
  table counted from 0 (row 0 is the first row, which GFM writes as the
  header), 0 to 9999; a color is a highlight color name (`yellow`, `orange`,
  `red`, `pink`, `purple`, `blue`, `teal`, `green`, `gray`).
- **Lenient reading.** Spaces or tabs around `=`, `,` and `:`, any letter
  case, and indices past the table's rows or columns (ignored) are accepted.
  Anything else (an unknown setting or color, a repeated setting or index, no
  settings, an indented comment, a blank line or no table below it) is an
  ordinary HTML comment.
- **Defaults.** Header row on, header column off, no tints: a table without
  the line, or with a line that only restates them. With the header row off,
  the first row is still written in the GFM header position; it is only
  drawn as a body row.
- **Tints.** A soft background of the highlight color; where a tinted row
  crosses a tinted column, the row's tint wins.
- **Writers.** Keep the line with its table, like the widths line. The app
  writes it only when something differs from the defaults (settings in the
  order above, indices ascending), keeps it byte for byte while the style is
  unchanged, and removes it when the style is back to the defaults. Indices
  follow their rows and columns when the app inserts, deletes, duplicates or
  moves them.
- **Consumers.** The block editor draws the headers and tints and never shows
  the line; Raw and the CodeMirror Live editor show it as text. `.md` export
  writes the content as stored; PDF export never prints the line and draws the
  header row (or not), the header column and the tints. GitHub and other
  Markdown renderers hide the comment.

## 13. Page markers (note Markdown)

An ordinary child page (§10.1) is shown in its parent as a **page block**: a
line in the parent's `content`

```
<!-- page: 0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f -->
```

that names the child by id. The block shows the child's current title (so a
rename never touches the parent), or "Untitled" when the title is empty, and
opens the child when clicked. An id that names no note shows a muted "Page not
found".

### 13.1 Grammar

- **Line.** After an optional trailing `\r`: `<!--`, optional spaces/tabs,
  `page:`, optional spaces/tabs, a lowercase hyphenated UUID, optional
  spaces/tabs, `-->`, optional trailing spaces/tabs. Alone on its line, with no
  leading indentation. Writers write exactly `<!-- page: <id> -->`.
- **Not markers.** A line inside fenced code (the fences of §9.1), an indented
  line, an uppercase id, an id that is not a UUID, or text after `-->`.
- **Columns.** A marker line in a column body (§11) is a marker.
- **Vectors.** `docs/contracts/page-marker-vectors.json` holds the shared
  cases (parse, ids in a note, append, remove). The Rust core
  (`src-tauri/src/features/notes/page_markers.rs`), the MCP server
  (`mcp/src/features/notes/page-markers.ts`) and the editor
  (`src/features/notes/model/page-marker.ts`) are tested against it.

### 13.2 Sync rules (every writer)

Each rule runs in the transaction of the operation that causes it. Rewriting a
parent sets its `content`, bumps its `version` (no `expectedVersion` guard:
the parent is not the note the caller named), sets its `updated_at` and
rewrites its link index (§9.3). A rewrite that changes nothing is skipped (no
version bump).

- **Create** (`create_note` with `parentId`): the marker of the new page is
  appended at the end of the parent, unless the request says the caller placed
  it (below).
- **Move** (`move_note_to_parent`): when the parent changes, every marker of
  the page is removed from the old parent and one is appended to the new
  parent. Moving to the top level only removes. A move that fails (conflict,
  cycle, row) changes no parent.
- **Delete** (`delete_note` of an ordinary page): every marker of the page is
  removed from its parent before the delete. Descendants deleted by
  `ON DELETE CASCADE` are not rewritten: their parents are deleted too.
- **Database rows are not pages.** Rows (`database_id` set) never get a marker
  and creating, moving or deleting a row never rewrites its host. A row can
  still be the parent of ordinary child pages, so it gets their markers.
- **Append.** Skipped when the parent already has a marker for the page, when
  the parent ends inside an unclosed fence, or when the result would exceed the
  content limit (§3). Otherwise the marker becomes the last line, after a
  blank line: no line break at the end of the parent → two line breaks before
  it, one → one more, two or more → none (an empty parent becomes the marker
  alone). No line break follows the marker. A parent written with `\r\n` gets
  `\r\n`.
- **Remove.** Every marker line of the page goes (fenced code untouched). So
  that no extra blank line stays, a blank line next to a removed line is
  removed with it when the removed line was followed by a blank line or the
  end of the note (the blank line before it, or the one after it when the
  marker was the first line). Removing the last line also removes the line
  break before it when the marker had none after it.
- **No backfill.** Child pages created before this rule have no marker; nothing
  adds one later.

### 13.3 Placement by the caller (`/page`)

`create_note` takes an optional `pageMarker`: `append` (default) or
`insertedByCaller`. The block editor's `/page` command creates the child with
`insertedByCaller`, so the core leaves the parent untouched; the editor then
inserts the block at the caret and saves the parent through the usual
`update_note` path. Only one of them ever writes the marker, so there is never
a duplicate. MCP's `create_note` always appends.

### 13.4 Removing a page block in the editor

Removing a page block by editing (Backspace, Delete, cut, typing over a
selection) never deletes on its own: the edit is held back and the app asks
"Delete «Title»?" (with the number of sub-pages deleted with it), saying the
deletion is permanent (there is no trash). Confirming applies the edit, saves
the parent without the marker, and then deletes the page (`delete_note`, whose
marker removal is then a no-op). Cancelling leaves the block where it was.
Reloads from other writers, a page the titles do not know, and a second block
of the same page are not held back.

### 13.5 Consumers

- **Block editor.** Shows page blocks and offers `/page`.
- **Raw and the CodeMirror Live editor.** Show the line as text; deleting it
  there deletes no page.
- **Links, search and export.** The line is an HTML comment: it is not a
  wiki-link (§9), `.md` export writes it as stored, and other Markdown
  renderers hide it.
- **Known gap.** Row moves and unlinks that reparent a row's ordinary child
  pages (§10.1) do not rewrite markers.

## 14. Meeting markers (note Markdown)

A meeting is shown in its host note (§1, v15) as a **meeting block**: a line in
the host's `content`

```
<!-- meeting: 0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f -->
```

that names the meeting by id. The block shows the meeting's own title, its
recording controls, its own notes and its transcript.

### 14.1 Grammar

- **Line.** After an optional trailing `\r`: `<!--`, optional spaces/tabs,
  `meeting:`, optional spaces/tabs, a lowercase hyphenated UUID, optional
  spaces/tabs, `-->`, optional trailing spaces/tabs. Alone on its line, with no
  leading indentation. Writers write exactly `<!-- meeting: <id> -->`.
- **Block.** The line is also a CommonMark block of its own (an HTML comment
  block that is that one line) at the top level of the note or of a column
  body. A marker line right after a paragraph line, a quote or a list item
  starts its own block (an HTML comment interrupts a paragraph), so it is a
  marker.
- **Not markers.** A line inside fenced code (§9.1) or inside a multi-line
  HTML block (`<div>` … `</div>`, or a comment opened on an earlier line), a
  line in a quote, callout or list item (including an indented continuation
  line), an indented line, an uppercase id or keyword, an id that is not a
  UUID, or text after `-->`.
- **Columns.** A marker line in a column body (§11) is a marker.
- **Vectors.** `docs/contracts/meeting-marker-vectors.json` holds the shared
  cases. `parse` (one line) and `prepend` are asserted by the Rust core
  (`src-tauri/src/features/meetings/markers.rs`), the MCP server
  (`mcp/src/features/notes/meeting-markers.ts`) and the editors
  (`src/features/meetings/model/meeting-marker.ts`). `ids` (which lines of a
  note show a meeting) is asserted by the three consumers that read markers:
  the block editor, the CodeMirror Live editor and the PDF export. The MCP
  server never reads markers; the Rust core reads only a note's leading marker
  lines (the v15 migration, §1), which are top-level blocks for every reader.

### 14.2 Rules

- **The row is the source of truth.** The meeting row owns its title, notes,
  transcript and recordings. The marker only says where the block shows.
- **No sync.** No writer adds, moves or removes markers on its own (unlike
  page markers, §13.2). The only automatic marker is the migration's (§1, v15)
  and the note that call detection creates (its content is the marker alone).
- **Insertion.** The editors' `/meeting` command calls `create_meeting
  { noteId, title?, kind? }` (default title `Meeting`, default kind `virtual`)
  and then inserts the marker at the caret, saving the note through the usual
  `update_note` path. The caret goes to the start of the next block when
  typing there inserts text (a paragraph, a list, a quote, a table, a layout
  whose first column starts with text); at the end of the note or of a
  column, or before a block that cannot take it at its start (a database, a
  meeting, a page, or a layout whose first column starts with one), it goes
  on a new empty paragraph.
  `create_meeting` never touches the note. When the editor is gone by the time `create_meeting` answers (the user
  switched notes), the app deletes the meeting it just created, so no meeting
  is left without a block. If that delete fails, the app logs the meeting id
  and the error code (every failed `delete_meeting` is logged that way) and
  nothing retries it: the meeting is an empty draft (no recording, no notes)
  that stays hosted by the note, listed by `list_meetings_for_note` and
  deleted with the note.
- **Removing a marker never deletes a meeting.** The meeting stays stored and
  listed by `list_meetings_for_note` (creation order: `created_at`, then
  insertion order for meetings created in the same millisecond). Only `delete_meeting` deletes a meeting
  (refused while it is recording, paused or starting; it removes its segments,
  transcription job and WAV files).
- **Transcription on delete.** Deleting a meeting (directly or with its host
  note) cancels its transcription instead of being refused: the job row goes
  in the same transaction as the meeting, so the worker can write nothing more
  for it, and after the commit the app tells the worker to stop a running job
  at its next checkpoint. A refused delete leaves the job alone.
- **Missing meeting.** A marker whose id names no stored meeting shows a
  "Meeting not found" block. Nothing rewrites the line.
- **Repeated markers.** Two markers of the same meeting show the same meeting
  twice.
- **Title.** 1–200 characters, the note title rules (§3); `rename_meeting`
  never touches the host note.
- **Notes.** Markdown text, at most 262 144 bytes, no NUL. `update_meeting_notes
  { meetingId, notes, expectedNotesVersion }` is guarded by `notes_version`
  (a mismatch is `conflict`) and bumps it; the recording controls bump
  `meetings.version`, not `notes_version`, so typing notes during a recording
  never conflicts with the recording.
- **Delete rules.** Deleting a note deletes every meeting it hosts (§1, v15).
  `delete_note` and `delete_database_rows` (§10.5) are refused
  (`validation_failed`) while a meeting hosted by the note, or by any note the
  call would delete with it, is recording or paused. The app removes the WAV
  files of the deleted meetings after the commit (best effort; a failure is
  logged with the meeting id and the error kind only, never a path).
- **Recordings sweep.** At startup, on a background thread (it never delays
  the window, and a failure never stops the app), the app moves the WAV files
  whose meeting no longer exists to the operating system's Trash (the Recycle
  Bin on Windows, the freedesktop.org Trash on Linux), so the user can get
  them back. It never deletes them: a file the Trash refuses stays where it
  is, the failure is logged with the meeting id and an error code only, and
  the sweep goes on with the next file. It only looks at regular files
  directly in its recordings folder whose name is one it writes
  (`<meeting-id>.wav`, `<meeting-id>-system.wav`, lowercase id); other names,
  folders and symlinks are never touched. It does not start while a
  recording is starting or live, and it never moves a file of the meeting the
  recorder holds. An explicit delete (`delete_meeting`, a note
  delete in the app) still removes that meeting's WAV files permanently.
- **MCP.** The server keeps markers as opaque lines (`get_note`, `update_note`)
  and exposes `get_meeting` (read-only: title, status, kind, times, notes and
  transcript; never file names). It applies the same delete guard.

### 14.3 Consumers

- **Block editor and CodeMirror Live editor.** Show the meeting block; Raw
  shows the line. Deleting the block deletes only the line.
- **Links and search.** The line is an HTML comment: not a wiki-link (§9).
- **Export.** `.md` export writes the line as stored (other Markdown renderers
  hide it); PDF export prints a short placeholder instead of the line.
- **Known gap.** A note deleted through MCP leaves its meetings' WAV files in
  the recordings folder until the app's next start, which moves them to the
  Trash (recordings sweep, §14.2).

## 15. Inline colors (note Markdown)

A span of text can carry a highlight or a text color, written as plain
Markdown (never raw HTML). Like §11–§13 this is a rendering convention of
`content`, not a write rule: writers store any Markdown, and every writer
must keep these spans byte for byte when it rewrites other parts of a note.

```
==default highlight== =={green}green highlight== =={red:text}red text==
```

- **Colors.** `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `teal`,
  `green`, `gray` (the same names as table tints, §12.2).
- **Highlight.** `==text==` paints a yellow background; `=={color}text==`
  picks another color. Only a known name forms a tag: `=={magenta}x==` is a
  yellow highlight whose text starts with `{magenta}`.
- **Text color.** `=={color:text}text==` colors the text itself and paints no
  background. Any lowercase name of 1 to 16 letters followed by `:text` forms
  the tag; a name that is not a color (`=={magenta:text}x==`) shows uncolored
  text, and the source is never rewritten.
- **One style per span.** A span is either highlighted or colored, never
  both. The app's toolbar replaces one with the other instead of nesting
  `==` (a run of three or more `=` never delimits).
- **Delimiters.** Same flanking rules as GFM strikethrough: `==` opens before
  non-space text and closes after it, so `a == b` stays text. Spans may hold
  other inline syntax (`=={blue:text}**bold**==`) and may appear in
  paragraphs, headings, lists, quotes, callouts, columns and table cells.
  Code spans and fenced code keep `==` literal.
- **Consumers.** The Live and block editors render the color and hide the
  delimiters away from the caret; Raw shows them muted. Text colors reuse the
  `--color-highlight-<color>-text` theme tokens (WCAG AA on the note
  background in light and dark mode). `.md` export writes the content as
  stored; PDF export keeps the colors. The MCP server stores and returns the
  spans as written.
