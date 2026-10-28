# Business Logic & Domain Model

**Essential domain concepts, entity lifecycles, invariants, and open product questions for `notacion`.**

Items marked **TBD — pending decision** are genuinely open. Do not silently invent product policy or pick a technology for them; ask the maintainer first (§4).

---

## 1. Product Purpose

`notacion` is a small local-first desktop notes application. Users **create, edit, save, and group** notes whose content is **Markdown**. The window has a **left sidebar** that lists all notes, organized into **groups**, and a **main area** on the right that renders the selected note's Markdown, including images. The app supports **light and dark mode**. An **MCP server** lets AI agents read and manipulate notes and groups.

**Storage decision (locked):** all data lives locally in **SQLite**. Note Markdown is stored as text in the database; groups and metadata are stored in the database. There are no loose `.md` files acting as a source of truth. Export/import of `.md` files, if ever added, is a copy, never the authority.

---

## 2. Core Domain Abstractions

| Concept               | Identity / Value         | Key Fields & Responsibilities                                                                                                                                                                                                      |
| --------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Note`**            | `NoteId` (Value Object)  | `id`, `title`, `content` (`MarkdownContent`), `groupId` (optional), `createdAt`, `updatedAt`. The unit the user edits and the sidebar lists. Persisted as a SQLite row.                                                            |
| **`Group`**           | `GroupId` (Value Object) | `id`, `name`, `createdAt`, `updatedAt`. Organizes notes in the sidebar. Nesting, ordering, and multi-group membership are **TBD — pending decision** (§4).                                                                         |
| **`MarkdownContent`** | Value Object             | The note body as Markdown text. Bounded by `MAX_NOTE_CONTENT_BYTES`. Treated as untrusted when rendered (it may be written by an AI agent through MCP).                                                                            |
| **`ImageAsset`**      | `ImageId` (Value Object) | An image referenced from a note's Markdown. How bytes are stored (SQLite blob vs app-data assets folder) is **TBD — pending decision** (§4). Notes reference images by app-managed identifier, never by arbitrary filesystem path. |
| **`ThemeMode`**       | Enum                     | `light`, `dark`. Whether a `system` (follow OS) mode exists is **TBD — pending decision**. The persisted preference is owned by Rust like all other data.                                                                          |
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
- **Group deletion**: what happens to the notes of a deleted group (ungroup vs delete vs block) is **TBD — pending decision**. Do not implement a policy until it is decided.
- **Atomic writes**: every mutation is a single SQLite transaction; a failed write leaves the previous state intact.

### 3.3 Selection & External Changes

1. When the selected note is deleted (by the UI or by MCP), the main area returns to an empty state; it never silently selects another note.
2. When the user switches notes quickly, a late response for the previously selected note MUST be discarded.
3. Changes made through MCP must become visible in the UI. The Rust core notifies the UI after mutations (`notes-changed` event); how out-of-process MCP writes are detected depends on the MCP topology (**TBD**, §4).
4. Concurrent edits of the same note by the UI and an AI agent need a conflict strategy (last-write-wins vs revision check). **TBD — pending decision**, tied to the MCP topology.

### 3.4 Markdown Rendering & Images

- Rendered Markdown is untrusted: sanitize HTML, never execute scripts, and keep an explicit CSP in `src-tauri/tauri.conf.json`.
- Images render only from app-managed storage. Loading remote (`http/https`) images is **TBD — pending decision**; keep it blocked by the CSP until decided.

### 3.5 No Hardcoded Placeholder Data

- Note titles, group names, and sample content shown in mockups or tests are placeholders only. Production code loads notes and groups through IPC; all UI copy goes through `messages.ts`.

---

## 4. Open Product & Technical Questions (Ask Before Locking Behavior)

Every item below is **TBD — pending decision**. Do not pre-build or assume an answer:

1. **Image storage**: SQLite blob vs app-data assets folder (and the matching reference format inside Markdown).
2. **MCP server topology**: Tauri sidecar binary vs separate process sharing the SQLite file, and the concurrency/locking strategy (WAL, busy timeout, single writer, change notification to the UI).
3. **Editor approach**: raw Markdown editor (with preview) vs WYSIWYG, including the save trigger (explicit save vs autosave).
4. **Markdown rendering library** for the webview.
5. **SQLite crate**: `rusqlite` vs `sqlx` vs `tauri-plugin-sql`.
6. **Group model details**: nesting, ordering, multi-group membership, and the deletion policy (§3.2).
7. **Theme**: whether a `system` mode exists in addition to `light` and `dark`.
8. **Remote images** in note Markdown (§3.4).
9. **Edit conflict strategy** between UI and MCP writes (§3.3).
