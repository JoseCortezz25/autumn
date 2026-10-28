# Architecture Patterns

**Architecture, process boundaries, layers, IPC protocols, and component patterns for `notacion`.**

---

## 1. Process Model & Boundaries

`notacion` is a desktop notes application built with **Tauri 2 (Rust)** and **React 19 (TypeScript + Vite)**. Three runtime boundaries exist:

1. **UI (Webview Frontend)**: React 19 inside the system webview. Owns layout (sidebar + main area), theme application, accessibility, ephemeral view state, and user intent capture.
2. **Local Core (Rust Main Process)**: Owns note/group use cases, validation, SQLite persistence, image storage, and preferences. There is no embedded Node.js server; React and Rust communicate via Tauri IPC.
3. **MCP Server (AI Entry Point)**: Exposes note/group operations to AI agents with the same intent-level operations the UI commands offer. It runs as a **separate stdio process** (TypeScript, `@modelcontextprotocol/sdk`, compiled with `bun build --compile`, shipped as a Tauri sidecar) that opens the same SQLite file and enforces the shared contract in `docs/contracts/notes-contract.md`.

---

## 2. Architectural Style: Modular Monolith + Selective Ports & Adapters + Atomic Design

- **Modular Monolith by Feature**: `src/features/` and `src-tauri/src/features/` are organized around capabilities (`notes`, `groups`, `images`, `theme`, `mcp`) rather than technical layers (`controllers/`, `services/`, `repositories/`).
- **Selective Ports & Adapters**: Use cases (`service.rs`) depend on ports (`ports.rs`) only where a real external boundary exists: the **note/group repository** (SQLite), the **image store** (BLOBs in SQLite), and the **MCP boundary** (tool schemas mapped onto use cases). Avoid traits for pure internal helpers.
- **Atomic Design in UI**: Shared UI (`src/shared/ui/`) and feature UI (`src/features/<feature>/ui/`) are structured into `atoms/`, `molecules/`, and `organisms/`.

### High-Level Dependency Flow

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        REACT FRONTEND (src/)                            │
│  app/ (AppShell: Sidebar region + Main region, theme context)           │
│    ↓                                                                    │
│  features/<feature>/                                                    │
│    ├── ui/organisms/   (NoteSidebar, NoteView, NoteEditor)              │
│    ├── hooks/          (useNotes, useNote, useGroups)                   │
│    ├── stores/         (segmented UI-only stores)                       │
│    ├── ui/molecules/   (NoteListItem, GroupHeader)                      │
│    ├── ui/atoms/       (Button, Icon)                                   │
│    └── api/            (note-client.ts, group-client.ts)                │
│  shared/ (ipc/client.ts, ipc/contracts.ts, ui/, i18n/)                  │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ Tauri IPC (invoke / Events)
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      RUST LOCAL CORE (src-tauri/)                       │
│  lib.rs (Composition, State management, generate_handler!)              │
│  features/<feature>/                                                    │
│    ├── commands.rs     (UI input adapter: DTO validation, error map)    │
│    ├── dto.rs          (Serde camelCase contracts)                      │
│    ├── service.rs      (Use cases, shared by UI commands and MCP)       │
│    ├── domain.rs       (Note, Group, NoteId, invariants)                │
│    ├── ports.rs        (NoteRepository, ImageStore)                     │
│    └── adapters/       (SQLite repository, image store)                 │
│  features/mcp/         (MCP input adapter: tool schemas → services)     │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Layer Responsibilities & Dependency Matrix

| Piece                                           | Must Do                                                                                               | Must Avoid                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **React Atom** (`ui/atoms/`)                    | Render a single primitive via props; manage visual variants                                           | Hooks with side effects, stores, IPC calls, outer margins                         |
| **React Molecule** (`ui/molecules/`)            | Compose 2+ atoms for one UI task; pass props down and events up                                       | Calling IPC clients, reading global stores, domain business rules                 |
| **React Organism** (`ui/organisms/`)            | Render a complete UI section; connect feature hooks to molecules/atoms                                | Raw `invoke()` / `listen()` calls, duplicating Rust domain policies               |
| **Feature Hook** (`hooks/`)                     | Coordinate UI interaction, manage `unlisten` lifecycle, discard stale responses                       | Becoming a second backend rule engine                                             |
| **Frontend IPC Client** (`api/`, `shared/ipc/`) | Wrap command names, typed DTOs, and `unknown` error normalization                                     | Importing React components or deciding business rules                             |
| **Tauri Command** (`commands.rs`)               | Receive DTO, validate boundary, extract `State`, invoke use case, map internal error to `AppErrorDto` | Raw SQL or business rules inline                                                  |
| **MCP Tool Handler** (`features/mcp/`)          | Validate tool input, invoke the same use case as the UI command, map errors to MCP results            | Raw SQL, extra capabilities the UI does not have, filesystem paths from input     |
| **Rust Use Case** (`service.rs`)                | Coordinate invariants, transactions, and change notification                                          | Depending on `WebviewWindow`, React concepts, or SQL row types                    |
| **Rust Domain** (`domain.rs`)                   | Enforce identities (`NoteId`, `GroupId`), limits, and invariants                                      | Importing `tauri`, the SQLite crate, or serialization attributes for wire formats |
| **Rust Adapter** (`adapters/`)                  | Translate between ports and SQLite rows / image storage; own migrations                               | Leaking row types or unmapped storage errors to the rest of the app               |

### Frontend Dependency Matrix

| From ↓ / To →                   | `app/` | `features/<same>`        | `features/<other>` | `shared/ui/organisms` | `shared/ui/molecules` | `shared/ui/atoms` | `shared/ipc` & `i18n` |
| ------------------------------- | ------ | ------------------------ | ------------------ | --------------------- | --------------------- | ----------------- | --------------------- |
| **`app/`**                      | ✅     | ✅                       | ✅                 | ✅                    | ✅                    | ✅                | ✅                    |
| **`features/<x>/ui/organisms`** | ❌     | ✅                       | ❌                 | ✅                    | ✅                    | ✅                | ✅                    |
| **`features/<x>/ui/molecules`** | ❌     | `atoms` only             | ❌                 | ❌                    | ✅                    | ✅                | `i18n` only           |
| **`features/<x>/ui/atoms`**     | ❌     | ❌                       | ❌                 | ❌                    | ❌                    | ✅                | `i18n` only           |
| **`features/<x>/hooks`**        | ❌     | `api`, `stores`, `model` | ❌                 | ❌                    | ❌                    | ❌                | ✅                    |
| **`features/<x>/api`**          | ❌     | `model`                  | ❌                 | ❌                    | ❌                    | ❌                | ✅                    |
| **`shared/ui/*`**               | ❌     | ❌                       | ❌                 | Equal/lower level     | `molecules`, `atoms`  | `atoms` only      | `i18n` only           |

---

## 4. IPC & Notification Protocols

| Need                                           | Mechanism                      | Contract Required                                                       |
| ---------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------- |
| List/get/create/update/delete notes and groups | Command + `invoke`             | Request DTO, Response DTO, `AppErrorDto`                                |
| Tell the UI that persisted data changed        | Tauri Event (`notes-changed`)  | `kebab-case` event name, payload `{ source: "external" }`, cleanup      |
| Incremental stream (only if one is introduced) | `Channel<T>` passed to command | Discriminated union, monotonic `seq`, receiver registered before invoke |
| AI agent operations                            | MCP process → shared SQLite    | Tool schema, same validation via `docs/contracts/notes-contract.md`     |

### Notification Rules

1. UI-initiated mutations return the updated DTO; the issuing feature hook refreshes its own snapshot. They do **not** emit `notes-changed` (that would cause self-refresh loops while autosaving).
2. Writes committed by another connection (the MCP process, or any external tool) are detected by a background thread polling `PRAGMA data_version` on the app connection every ~1 s. `data_version` only changes when a **different** connection commits, so the app's own writes never trigger it. On change, Rust emits `notes-changed` to the `main` window.
3. Events are invalidation signals: on receipt, the UI re-queries the authoritative snapshot instead of trusting the payload as data. The open note is reloaded only if it has no unsent edits; otherwise the next save surfaces a `conflict`.

---

## 5. Error Handling & Contract Serialization

```rust
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateNoteContentRequest {
    pub note_id: String,
    pub content: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppErrorDto {
    pub code: String,
    pub message: String,
    pub retryable: bool,
    pub request_id: String,
}
```

- All Tauri commands return `Result<TDto, AppErrorDto>`. Stable codes: `validation_failed`, `not_found`, `conflict`, `permission_denied`, `storage_error`, `internal_error`.
- Commands are `async` and run SQLite work on the blocking pool (`spawn_blocking`); the connection `Mutex` is locked only inside that closure, never across `.await`.
- `add_image` receives the raw image bytes as the IPC body (`tauri::ipc::Request`), with metadata in the `x-notacion-image-mime` / `x-notacion-note-id` headers.
- `shared/ipc/client.ts` catches rejected `invoke()` promises, normalizes `unknown` into a typed `AppError`, and surfaces `code` for i18n and `requestId` for log correlation.
- MCP tool handlers map the same internal errors to MCP error results using the same stable codes.
