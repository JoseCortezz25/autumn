# Critical Constraints

**Non-negotiable architectural and engineering rules for `notacion` (Tauri 2 + Rust + React 19 + TypeScript).**

---

## 1. Modular Monolith with Selective Ports and Adapters

- **NEVER**: Put business rules, SQL, or storage logic inside React components or raw `#[tauri::command]` functions.
- **NEVER**: Create empty Clean Architecture boilerplate layers or traits for pure functions without an external side effect or a second plausible implementation.
- **ALWAYS**: Organize `src/features/` (React) and `src-tauri/src/features/` (Rust) by feature module (`notes`, `groups`, `images`, `theme`, `mcp`).
- **ALWAYS**: Follow the execution flow across the IPC boundary:

```text
User intent
  → React Organism / Feature Hook
  → Typed Frontend IPC Client (src/features/<feature>/api/ + src/shared/ipc/)
  → Tauri Command (input adapter in src-tauri/src/features/<feature>/commands.rs)
  → Rust Use Case / Service (src-tauri/src/features/<feature>/service.rs)
  → Port (trait in ports.rs: NoteRepository, ImageStore)
  → Concrete Adapter (SQLite / image storage in adapters/)
```

AI agents enter through the separate MCP process (`mcp/`, TypeScript) that shares the SQLite file. It cannot call Rust use cases directly, so it MUST enforce the same limits and invariants, defined once in `docs/contracts/notes-contract.md`, and refuse to run on a `PRAGMA user_version` mismatch.

---

## 2. Atomic Design for All UI Components

- **NEVER**: Build monolithic components that mix primitive rendering, multi-control composition, and feature/IPC orchestration.
- **NEVER**: Call IPC clients, feature hooks, or global stores inside **Atoms** or **Molecules**.
- **ALWAYS**: Classify every UI component in `src/shared/ui/` (2+ features) and `src/features/<feature>/ui/` (1 feature):

| Level                       | Responsibility                                                                              | Allowed State & Dependencies                                           | Forbidden                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Atom** (`atoms/`)         | Smallest visual primitive (`Button`, `Icon`, `Input`, `Badge`)                              | Props only; internal visual states (hover/focus/disabled)              | Hooks with side effects, IPC calls, stores, domain types, outer margins (`margin`, `top`, `left`) |
| **Molecule** (`molecules/`) | Unit combining 2+ atoms (`Dialog`, `Popover`, `NoteListItem`, `GroupHeader`, `ThemeToggle`) | Ephemeral UI state (`useState`, `useRef`); props down, events up       | IPC calls, feature/app stores, domain orchestration, outer layout positioning                     |
| **Organism** (`organisms/`) | Self-contained section (`NoteSidebar`, `NoteView`, `NoteEditor`, `CreateGroupDialog`)       | Feature hooks, segmented UI stores, composition of molecules and atoms | Raw `invoke()` calls (must go through feature hooks + typed IPC clients)                          |

**Import direction rule**: `Organism → Molecule → Atom`. Lower levels never import from higher levels.

---

## 3. Zero Raw `invoke()` or `listen()` in Components

- **NEVER**: Import `invoke` from `@tauri-apps/api/core` or `listen`/`Channel` directly inside React components.
- **ALWAYS**: Encapsulate every command and event subscription in `src/features/<feature>/api/<feature>-client.ts` backed by `src/shared/ipc/client.ts`, consumed through a feature hook.

```ts
// ❌ FORBIDDEN in UI components
import { invoke } from '@tauri-apps/api/core';
const notes = await invoke('list_notes');

// ✅ CORRECT: Typed IPC client + feature hook
// src/features/notes/api/note-client.ts
import { ipcInvoke } from '@/shared/ipc/client';
import type { NoteSummaryDto } from './note.contracts';

export function listNotes(): Promise<NoteSummaryDto[]> {
  return ipcInvoke<NoteSummaryDto[]>('list_notes');
}
```

---

## 4. Intent-Driven Commands (No Universal Gateways)

- **NEVER**: Expose generic commands such as `execute(action, payload)`, `exec_sql(query)`, or `eval_command(raw)`. The same applies to MCP tools: no raw-SQL or generic "mutate" tool.
- **ALWAYS**: Define narrow `snake_case` commands (`list_notes`, `get_note`, `create_note`, `update_note_content`, `move_note_to_group`, `delete_group`) with dedicated request/response DTOs.
- **ALWAYS**: Keep `src-tauri/src/lib.rs` for composition, state registration, and `tauri::generate_handler![]`. `main.rs` remains a minimal entrypoint.

---

## 5. Three Distinct Representations (DTO ≠ Domain ≠ Persistence)

- **NEVER**: Reuse one struct as the IPC DTO, the domain entity, and the SQLite row (or MCP tool schema).
- **NEVER**: Expose database file paths, SQL, or raw storage errors in IPC DTOs or MCP results.
- **ALWAYS**: Annotate Rust IPC DTOs with `#[serde(rename_all = "camelCase")]` (and `deny_unknown_fields` on strict inputs).
- **ALWAYS**: Normalize errors into `AppErrorDto` with stable `snake_case` codes (`validation_failed`, `not_found`, `conflict`, `permission_denied`, `storage_error`, `internal_error`), `message`, `retryable`, and `requestId`. Never assume a rejected `invoke()` promise is a JS `Error`.

---

## 6. Four-Tier Boundary Validation in Rust

TypeScript typing and Serde deserialization only check shape. Every command or MCP tool that reads or mutates data MUST validate:

1. **Shape**: Serde types, closed enums, required fields.
2. **Limits**: title 1–200 chars, `MAX_NOTE_CONTENT_BYTES` (1 MiB), group name 1–80 chars, images ≤ 10 MB with an allow-listed MIME type, search text ≤ 200 chars (see `docs/contracts/notes-contract.md`).
3. **Invariants**: The note exists; a referenced `groupId` exists; the requested transition is valid for the current state.
4. **Authority**: The caller may perform the operation: UI commands are granted only to the `main` window via capabilities; MCP exposes only the declared note/group tools; image references resolve only inside app-managed storage (never arbitrary paths from input).

---

## 7. Security, Capabilities, and Untrusted Content

- **NEVER**: Trust UI flags or hidden buttons as authorization; enforce rules in the Rust core.
- **NEVER**: Build SQL by string concatenation; always use parameterized queries.
- **NEVER**: Assume `capabilities/default.json` restricts custom `#[tauri::command]` functions automatically, or that `std::fs` inherits plugin scopes. Declare commands in `build.rs` (`tauri_build::AppManifest::commands`) with explicit permissions.
- **NEVER**: Log full note content; log IDs and `requestId`.
- **ALWAYS**: Treat note Markdown as untrusted (MCP lets AI agents write it). Never render raw HTML (no `rehype-raw`) and keep the explicit CSP in `tauri.conf.json`.

---

## 8. Single Authority per State & Concurrency Discipline

- **NEVER**: Mirror the database in a global frontend store (`useAppStore`, `useGlobalStore`).
- **NEVER**: Hold a synchronous `MutexGuard` across `.await`. Extract data, drop the guard, do the I/O, reconcile under a short lock.
- **ALWAYS**: Respect state ownership:
  - **React**: Presentation state (selected note, open dialogs, sidebar collapse, unsent edits).
  - **Rust Local Core**: Notes, groups, images, theme preference, and the SQLite connection(s).
- **ALWAYS**: Discard stale async responses when the selected note changes, and clean up listeners idempotently (`unlisten`).
- **ALWAYS**: Wrap each mutation in one SQLite transaction. Multi-process safety relies on WAL, `busy_timeout` (5 s), and optimistic concurrency (`notes.version` + `conflict`).

---

## 9. Naming, Language, and No-Hardcoding Discipline

- **NEVER**: Write source-code identifiers or filenames in Spanish. All TypeScript and Rust identifiers MUST be English.
- **NEVER**: Hardcode UI copy or sample note/group data in JSX. All UI copy goes through `messages.ts`.
- **NEVER**: Create a generic `utils/` folder. Name modules by responsibility (`error_mapping`, `markdown_sanitizer`, `format-timestamp.ts`).
- **ALWAYS**: Use **named exports** in TypeScript/React (except framework entrypoints that require a default export).

---

## Verification Checklist for Agents

- [ ] Does the feature respect `UI Organism → Hook → IPC Client → Tauri Command → Service → Port → Adapter`, and does MCP reuse the same service?
- [ ] Are UI components classified into `atoms/`, `molecules/`, `organisms/` with zero IPC/store access in atoms and molecules?
- [ ] Are DTOs, domain models, and SQLite rows separate, with DTOs using `#[serde(rename_all = "camelCase")]`?
- [ ] Does the Rust entry point validate Shape, Limits, Invariants, and Authority?
- [ ] Are mutations transactional, `MutexGuard`s dropped before `.await`, and SQL parameterized?
- [ ] Are identifiers English and UI copy routed through `messages.ts`?
- [ ] Does the change respect the final decisions in `business-logic.md` §4 and the shared contract in `docs/contracts/notes-contract.md`?
