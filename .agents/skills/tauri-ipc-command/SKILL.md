---
name: tauri-ipc-command
description: 'Trigger: Tauri command, invoke, IPC contract, DTO, event, create_note. Create end-to-end typed Tauri 2 IPC commands and frontend clients.'
license: Apache-2.0
metadata:
  author: 'JoseCortezz25'
  version: '1.0'
---

## Activation Contract

Load this skill when:

- Adding or modifying a `#[tauri::command]` in `src-tauri/src/features/<feature>/commands.rs`.
- Defining IPC Request/Response DTOs or event payloads between Rust and TypeScript.
- Creating or updating a frontend IPC client in `src/features/<feature>/api/<feature>-client.ts`.

## Hard Rules

- Never call `@tauri-apps/api/core` `invoke` directly inside React components; encapsulate every call in `src/features/<feature>/api/<feature>-client.ts` via `src/shared/ipc/client.ts`.
- Commands must be intent-specific in `snake_case` (`list_notes`, `create_note`, `move_note_to_group`). Never create generic `execute(action, payload)` or `exec_sql(query)` gateways.
- Separate IPC DTOs (`dto.rs`) from domain entities (`domain.rs`) and SQLite rows (`adapters/`).
- Annotate Rust DTOs with `#[serde(rename_all = "camelCase")]` (and `deny_unknown_fields` on strict request structs).
- Every command must validate **Shape**, **Limits**, **Invariants**, and **Authority**, and return `Result<TDto, AppErrorDto>`.
- Mutating commands emit `notes-changed` after commit; the UI treats it as an invalidation signal.

## Decision Gates

| Communication Pattern              | Mechanism                         | Contract Requirement                                                       |
| ---------------------------------- | --------------------------------- | -------------------------------------------------------------------------- |
| Request / Response operation       | `#[tauri::command]` + `invoke<T>` | `RequestDto` (`camelCase`), `ResponseDto`, `AppErrorDto`                   |
| Persisted data changed             | Tauri Event                       | `kebab-case` event name, payload DTO (affected IDs), idempotent `unlisten` |
| Incremental stream (if introduced) | `tauri::ipc::Channel<StreamDto>`  | Discriminated union with monotonic `seq`                                   |

## Execution Steps

1. Define the Rust Request/Response DTOs in `src-tauri/src/features/<feature>/dto.rs` with `#[serde(rename_all = "camelCase")]`.
2. Implement the use case in `service.rs` enforcing limits and invariants (shared with MCP).
3. Expose the thin `#[tauri::command]` in `commands.rs`, mapping internal errors to `AppErrorDto` with `request_id`.
4. Register the command in `src-tauri/src/lib.rs` (`tauri::generate_handler![]`) and in `build.rs` / `permissions/` when it mutates data.
5. Create matching TypeScript contracts and client functions in `src/features/<feature>/api/` using `src/shared/ipc/client.ts` to normalize `unknown` rejections.
6. Add a Rust serialization test verifying the exact `camelCase` JSON wire format for success and error payloads.

## Output Contract

Return:

- Rust DTO, command, and service files created or updated.
- Frontend contract and IPC client files created or updated.
- Serialization test verifying `camelCase` JSON compatibility between Rust Serde and TypeScript.

## References

- `../../../.claude/rules/ipc-and-contracts.md` — Normative IPC and DTO contract rules.
- `../../../.claude/knowledge/architecture-patterns.md` — IPC and notification protocols.
