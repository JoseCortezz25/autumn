# Business Logic & Domain Model

**Essential domain concepts, entity lifecycles, invariants, and open product questions for `notacion`.**

The product and technology decisions in §4 are **final**. Anything not covered there is still open: ask the maintainer before inventing product policy.

---

## 1. Product Purpose

`notacion` is a small local-first desktop notes application. Users **create, edit, save, and group** notes whose content is **Markdown**. The window has a **left sidebar** that lists all notes, organized into **groups**, and a **main area** on the right that renders the selected note's Markdown, including images. The app supports **light and dark mode**. An **MCP server** lets AI agents read and manipulate notes and groups.

**Storage decision (locked):** all data lives locally in **SQLite**. Note Markdown is stored as text in the database; groups and metadata are stored in the database. There are no loose `.md` files acting as a source of truth. Export/import of `.md` files, if ever added, is a copy, never the authority.

---

## 2. Core Domain Abstractions

| Concept               | Identity / Value         | Key Fields & Responsibilities                                                                                                                                                                                                      |
| --------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Note`**            | `NoteId` (Value Object)  | `id`, `title`, `content` (`MarkdownContent`), `groupId` (optional), `version`, `createdAt`, `updatedAt`. The unit the user edits and the sidebar lists. Persisted as a SQLite row; `version` drives optimistic concurrency (§3.3). |
| **`Group`**           | `GroupId` (Value Object) | `id`, `name`, `position`, `createdAt`, `updatedAt`. Flat (no nesting); a note belongs to at most one group; ordered by `position`; name unique case-insensitively (§4).                                                            |
| **`MarkdownContent`** | Value Object             | The note body as Markdown text. Bounded by `MAX_NOTE_CONTENT_BYTES`. Treated as untrusted when rendered (it may be written by an AI agent through MCP).                                                                            |
| **`ImageAsset`**      | `ImageId` (Value Object) | An image referenced from a note's Markdown. Bytes are stored as a BLOB in the SQLite `images` table and referenced as `notacion-image://<id>`, never by filesystem path (§4).                                                      |
| **`ThemeMode`**       | Enum                     | `light`, `dark`, `system` (follows `prefers-color-scheme` live). Persisted by Rust in the SQLite `settings` table (key `theme`, default `system`).                                                                                 |
| **`McpTool`**         | Tool name                | One note/group operation exposed to AI agents (e.g. `list_notes`, `create_note`). Each tool maps 1:1 to an existing Rust use case; MCP never gets a capability the UI commands do not have.                                        |

---

## 3. Critical Domain Invariants

### 3.1 Single Source of Truth

1. SQLite, accessed only through the Rust repository port, is the only authority for notes, groups, images, and preferences.
2. React never keeps a full mirror of the database; it queries snapshots through IPC and holds only presentation state (selected note, open dialogs, unsent edits).
3. UI commands and MCP tools call the **same** Rust use cases (`service.rs`). Validation, invariants, and limits are enforced once, in the core, for both entry points.

### 3.2 Note & Group Lifecycle

```text
create_note ──► persisted (title, content, groupId?)
   ├──► update content / rename / move to group ──► persisted (updatedAt advances)
   └──► delete_note ──► removed (terminal)
```

- **Referential integrity**: a note's `groupId`, when present, MUST reference an existing group. Enforce it in the service and with a SQLite foreign key.
- **Group deletion**: deleting a group moves its notes to "Ungrouped" (`ON DELETE SET NULL`); notes are never deleted with their group.
- **Atomic writes**: every mutation is a single SQLite transaction; a failed write leaves the previous state intact.

### 3.3 Selection & External Changes

1. When the selected note is deleted (by the UI or by MCP), the main area returns to an empty state; it never silently selects another note.
2. When the user switches notes quickly, a late response for the previously selected note MUST be discarded.
3. Changes made through MCP must become visible in the UI. The core polls `PRAGMA data_version` every ~1 s and emits `notes-changed` to the main window when another connection committed (§4.3).
4. Concurrent edits use **optimistic concurrency**: `update_note` takes `expectedVersion`; a mismatch fails with the `conflict` error code, and the UI reloads the note and shows a non-blocking notice.

### 3.4 Markdown Rendering & Images

- Rendered Markdown is untrusted: the live preview styles CodeMirror ranges from the GFM syntax tree and builds widgets (images, tables, checkboxes) with `textContent`/DOM APIs only; raw HTML is never rendered (it stays visible as source), and an explicit CSP lives in `src-tauri/tauri.conf.json` (CodeMirror's injected base styles use Tauri's per-load style nonce in production).
- Images render only from SQLite through the `notacion-image://` URI scheme. Remote (`http/https`) images are blocked by the CSP for now.
- Link chips: in the block editor, a bare `http(s)://` / `www.` URL or `<autolink>` shows as a chip with the site's favicon and the page title (Notion's link mention); `[text](url)` links stay text. The Markdown never changes. The title and favicon come from one network fetch per page made by Rust (§4.13); offline, on failure or behind a sign-in, the chip shows a generic link icon and a name derived from the URL (`sharepoint.com · 01_GENERAL INFO`). A double click, `⌘`/Ctrl+click or Enter on the selected chip opens the URL in the system browser; `⌘K` edits it. Details: `docs/block-editor/parity.md` §25.13.
- Column layouts are Pandoc fenced divs (`:::: columns`, `::: column` … `:::`, `::::`; 2–5 columns, top level only, optional `{.column width="40%"}`). The block editor shows them side by side and keeps every fence as written; anything that is not a valid layout stays text. Syntax and consumer rules: `docs/contracts/notes-contract.md` §11.

### 3.5 No Hardcoded Placeholder Data

- Note titles, group names, and sample content shown in mockups or tests are placeholders only. Production code loads notes and groups through IPC; all UI copy goes through `messages.ts`.

---

## 4. Decided Product & Technical Choices (Final)

The shared limits and invariants both writers (app and MCP) must enforce live in `docs/contracts/notes-contract.md`.

1. **Storage**: all data in one local SQLite file, `notacion.db`, in the Tauri app-data directory. Crate: `rusqlite` (feature `bundled`). WAL mode, `busy_timeout` 5 s, `foreign_keys = ON`. Rust owns the schema and migrations, versioned with `PRAGMA user_version`.
2. **Images**: BLOBs in the `images` table (`id`, `note_id` nullable FK `ON DELETE SET NULL`, `mime`, `bytes`, `size`, `created_at`). Limit 10 MB; allow-list `image/png`, `image/jpeg`, `image/gif`, `image/webp` (SVG is **not** allowed); the declared type must match the file signature. Markdown references them as `notacion-image://<id>`, served by a Tauri URI scheme protocol registered with `register_asynchronous_uri_scheme_protocol`. Remote images are blocked by the CSP.
3. **MCP server**: a **separate stdio process** written in TypeScript (`@modelcontextprotocol/sdk`) under `mcp/`, compiled with `bun build --compile` using `bun:sqlite`, shipped as a Tauri sidecar, opening the same SQLite file. At startup it checks `PRAGMA user_version` and refuses to run on mismatch. It enforces the same contract as the Rust core (`docs/contracts/notes-contract.md`). The app detects its writes by polling `PRAGMA data_version` and emits `notes-changed`. Implemented in `mcp/` (see `mcp/README.md`): tools `list_groups`, `list_notes`, `get_note`, `search_notes`, `create_note`, `update_note`, `append_to_note`, `move_note_to_group`, `delete_note`, `create_group`, `rename_group`, `delete_group`, `get_backlinks`, `get_note_graph`; no image upload. The database path is `NOTACION_DB_PATH` or the Tauri app-data `notacion.db`. Machine-readable limits live in `docs/contracts/notes-contract.json`, asserted by `src-tauri/src/contract_tests.rs` and `mcp/test/contract.test.ts`.
4. **Conflicts**: optimistic concurrency with `notes.version`; `update_note` requires `expectedVersion` and fails with `conflict` on mismatch. Moving a note between groups does not bump `version`.
5. **Markdown rendering**: CodeMirror 6 live preview (decorations over `@lezer/markdown` GFM); no raw HTML rendering; images through the custom scheme; links open in the system browser with Cmd/Ctrl+click.
6. **Editor**: CodeMirror 6 with two editing modes on the same document: `raw` (Markdown source) and `live` (Obsidian-style live preview, the default). Cmd/Ctrl+E toggles; the `editor_mode` setting is `toggle` or `live_only` (legacy `view_only` reads as `live_only`). The stored Markdown is exactly what was typed (no normalization). Debounced autosave (~600 ms) of the body plus save on blur/switch and on window close/hide (close waits up to 2 s for the flush). The title is saved only when committed (blur, Enter, switching notes, closing/hiding the window), never by the body autosave, so a rename never propagates through intermediate titles. Pasting or dropping an image stores it via `add_image` and inserts `![](notacion-image://<id>)` at the cursor as a paragraph of its own (blank lines around it, added only where missing).
7. **Export**: `export_note`, `export_group`, `export_all_notes` open a native folder picker from Rust (`tauri-plugin-dialog`, no dialog/fs permission granted to the webview) and write `.md` copies with sanitized, collision-suffixed names; referenced images go to `assets/` and links are rewritten in the copy only. PDF export covers the same three scopes and folder layout: `begin_pdf_export` opens the picker and returns an opaque session plus the notes, the webview renders each note with `@react-pdf/renderer` (lazy chunk; built-in Helvetica/Courier, so only WinAnsi characters print) and sends the bytes as a raw body to `write_pdf_export_file` (session, note-in-session, `%PDF-` and 100 MB checks; Rust names the file from the stored title), and `finish_pdf_export` returns the summary. SQLite stays the authority.
8. **Groups**: flat, at most one group per note (nullable `group_id`), `position` for ordering, name 1–80 chars unique case-insensitively. Deleting a group ungroups its notes. Notes are ordered by `updated_at DESC` inside each group (pinning may come later).
9. **Theme**: `light` / `dark` / `system`, persisted in the SQLite `settings` table, applied with CSS custom properties keyed on `<html data-theme>`; `system` follows `prefers-color-scheme` live.
10. **Note references**: Obsidian-style `[[Title]]` / `[[Title|alias]]` links (grammar, resolution and limits in `docs/contracts/notes-contract.md` §9, shared test vectors in `docs/contracts/wikilink-vectors.json`). Links resolve **at query time** by normalized title (trim + Unicode lowercase, stored as `notes.title_key`); when titles repeat, the **oldest** note wins. The `note_links` index (schema v2) is rebuilt in the same transaction as every content write, and a title change rewrites links that resolved to the renamed note in other notes (bumping their `version`). The editor offers `[[` autocomplete and link chips, each note shows "Linked mentions", and a graph view (Cmd/Ctrl+G, global or local) renders the link graph with `react-force-graph-2d`.
11. **Databases (inside notes)**: a note hosts up to 20 databases; each row is a child note with `database_id` set and typed values in `notes.properties` keyed by column id (contract §10). Column types: `text`, `number`, `select`, `checkbox`, `date`, `url`, `email`, `phone` (stored strings with lenient format checks shared by Rust and the MCP) and `created_time`, `last_edited_time` (computed from the row's `createdAt` / `updatedAt`, read-only). A type change never rewrites values; misfits are reported in `invalidColumnIds`. A stored type a newer build wrote reads as unsupported and read-only instead of failing. Rows are listed in a persisted manual order (`notes.row_position`, schema v14; new rows go last, editing never moves a row) that `reorder_database_row` changes (also an MCP tool); `duplicate_database_rows` and `delete_database_rows` (app only) copy or permanently delete up to 500 rows in one transaction. The table view (hidden columns and one sort) lives in `databases.view`, guarded by its own `view_version` so it never conflicts with schema changes (`schema_version`); the app sorts rows client-side, and the MCP server returns the view read-only. The UI follows Notion's layout: title with view settings and a "New" button, "Aa Name" title column, "+ Add property" (name + type grid), a property menu per header (rename, edit options, change type, sort, hide, insert left/right, duplicate, delete), "+ New page" (creates the row, then names it inline through the title-only `rename_database_row` command), and View settings (property visibility with drag or Alt+Arrow reorder, sort, edit properties).
12. **CSP & capabilities**: restrictive CSP (self + the image and favicon schemes; inline styles only in `devCsp` for Vite HMR). Capabilities grant only the app commands, event listen/unlisten, and opening external URLs, to the `main` window only.
13. **Link previews**: `get_link_preview { url } → { title, faviconId, finalUrl }` (main window only, no MCP tool). Rust fetches each page once (`ureq`, blocking pool) under the policy in `.claude/rules/security-and-capabilities.md` §4: `http`/`https` only, no credentials, ≤ 2048 bytes, public addresses only (checked on the URL, on every resolved address and after each of at most 3 redirects), ~5 s timeouts, no cookies or auth, a generic User-Agent, ≤ 256 KB of HTML. Title: `og:title`, then `<title>` (entities decoded, whitespace collapsed, ≤ 200 chars); `null` when the fetch ended on a sign-in page on another host. Favicon: `<link rel~=icon>` (never SVG), else `/favicon.ico`, ≤ 64 KB, PNG/ICO/JPEG/GIF/WebP by signature. Cache: in memory (deduplicating fetches in flight) and on disk in the app's cache directory (`link-previews/`, not SQLite): previews 7 days, failures 1 hour, favicons by content hash, served as `notacion-favicon://<sha256-hex>`. Code: `src-tauri/src/features/link_previews/`; UI: `docs/block-editor/parity.md` §25.13.
14. **Tables (block editor)**: GFM tables stay GFM. Column widths and the table style (header row, header column, row and column tints from the highlight palette) live in hidden HTML comments right above the table (`<!-- table-widths: … -->`, `<!-- table-style: … -->`, either order; contract §12), written only when they differ from the defaults (header row on, header column off, no tints) and kept byte for byte otherwise. With the header row off, the first row is still the GFM header, only drawn as a body row; a row tint wins over a column tint. Notion-like row and column handles and menus (header switch, Color, insert, duplicate, clear, delete, drag to reorder; `⌥⌘R` / `⌥⌘C` from a cell) and the table's block menu (Turn into database, Fit to width, header switches) change the table in one undo step each, with indices, widths, alignments and tints kept in step; deleting the only row or only column deletes the table. "Turn into database" calls `create_database_from_table` (main window only, no MCP tool: database, text columns and rows in one transaction; the first column becomes the row titles) and replaces the table block with the database embed. Code: `src/features/notes/block-editor/extensions/table-*.ts`; UI: `docs/block-editor/parity.md` §25.15.
15. **Nested pages (block editor)**: an ordinary child page (`parent_id` set, `database_id` null) shows in its parent as a page block, the line `<!-- page: <note-id> -->` (contract §13, shared vectors in `docs/contracts/page-marker-vectors.json`). The block shows the child's live title and opens it; an unknown id shows "Page not found". Both writers keep markers in sync inside the same transaction: `create_note` with `parentId` appends one (unless `pageMarker: insertedByCaller`, used by `/page`, which inserts the block at the caret and saves the parent itself), `move_note_to_parent` moves it between parents, `delete_note` removes it; the rewritten parent gets `version + 1`. Database rows never get a marker. Removing a page block in the editor always asks first ("Delete «Title»?", sub-page count, permanent: no trash); confirming saves the parent, then deletes the page. No backfill for older child pages.
