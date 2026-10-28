---
paths: src/**/*.{ts,tsx}, src-tauri/**/*.rs
---

# IPC Protocols, DTOs & Contract Rules

All communication between the React webview (or an MCP client) and the Rust local core crosses a trust and serialization boundary.

---

## 1. Three Separate Representations

Never collapse these three models into one shared struct:

1. **IPC DTO (`dto.rs` / `*.contracts.ts`)**: What crosses the Tauri boundary (`CreateNoteRequest`, `NoteDto`, `AppErrorDto`). MCP tool input/output schemas are a sibling boundary format, also kept separate from the domain.
2. **Domain Model (`domain.rs`)**: Internal entities and value objects (`Note`, `Group`, `NoteId`, `GroupId`, `MarkdownContent`).
3. **Persistence Model (`adapters/*.rs`)**: SQLite rows and column mapping, private to the repository adapter.

---

## 2. Serde & TypeScript Contract Alignment

- Annotate every Rust DTO with `#[serde(rename_all = "camelCase")]`.
- Use `deny_unknown_fields` on strict command input structs when rejecting unexpected fields is desired.
- Use closed enums or explicitly tagged discriminated unions (`#[serde(tag = "kind", rename_all = "camelCase")]`) for variable payloads.
- Add serialization fixture tests in Rust (`serde_json::to_value` / `from_value`) whenever introducing or changing an IPC DTO so `note_id` vs `noteId` mismatches fail deterministically at test time.

---

## 3. Four-Level Boundary Validation

Every Tauri command (`commands.rs` + `service.rs`) and every MCP tool must enforce:

1. **Shape**: Validated by Serde deserialization.
2. **Limits**: Non-empty IDs, `MAX_NOTE_CONTENT_BYTES`, title/group name length, image size, bounded arrays.
3. **Invariants**: The target note/group exists; a referenced `groupId` exists; the transition is valid.
4. **Authority**: The command is granted to the calling window; MCP exposes only declared note/group tools; image references resolve only inside app-managed storage.

---

## 4. Public Error Contract (`AppErrorDto`)

- Commands return `Result<T, AppErrorDto>`.
- `AppErrorDto` carries:
  - `code`: stable `snake_case` identifier (`validation_failed`, `not_found`, `permission_denied`, `storage_error`, `internal_error`)
  - `message`: safe diagnostic summary (never SQL, file paths, or stack traces)
  - `retryable`: boolean
  - `request_id`: correlation ID logged in Rust
- In TypeScript, `src/shared/ipc/client.ts` normalizes `unknown` promise rejections into `AppErrorDto` before hooks or UI components consume them.

---

## 5. Events vs `Channel`

- Use a `kebab-case` Tauri event (`notes-changed`) as an invalidation signal after mutations; the UI re-queries the authoritative snapshot on receipt.
- Use `tauri::ipc::Channel` only for incremental streams (none exist today); include a monotonic `seq` and register the handler before invoking the command.
- Do not use global events as data streams or as unvalidated command substitutes.
