---
name: rust-tauri-core
description: 'Trigger: Rust core, src-tauri, service.rs, domain.rs, ports.rs, adapters, SQLite repository, migrations, MCP handler, Tokio mutex. Build modular Rust backend features in Tauri 2.'
license: Apache-2.0
metadata:
  author: 'JoseCortezz25'
  version: '1.0'
---

## Activation Contract

Load this skill when:

- Writing or refactoring Rust code under `src-tauri/src/`.
- Designing feature modules (`commands.rs`, `dto.rs`, `service.rs`, `domain.rs`, `ports.rs`, `adapters/`).
- Working on SQLite persistence, schema migrations, MCP tool handlers, shared state (`app_state.rs`), or Tokio concurrency.

## Hard Rules

- Keep `src-tauri/src/lib.rs` solely for dependency composition, `manage()`, plugins, and `generate_handler![]`.
- Introduce a trait in `ports.rs` only for a real external boundary: the note/group repository (SQLite), the image store, or a second plausible implementation.
- UI commands and MCP tools call the **same** use case in `service.rs`; never duplicate validation or business rules in an input adapter.
- Never hold a synchronous `MutexGuard` across an `.await`. Clone or extract values, drop the lock, `.await` the I/O, and re-lock briefly to reconcile.
- Do not serialize the entire application behind a single global `Mutex`; partition state by owner (repository, image store, preferences).
- Never use `.unwrap()` or `.expect()` on fallible runtime paths; propagate with `?` into domain errors mapped to `AppErrorDto`.
- Every mutation runs in one SQLite transaction with parameterized queries. Do not pick the SQLite crate, image storage, or MCP topology on your own: they are **TBD — pending decision**.

## Decision Gates

| Need                                                  | Pattern in `src-tauri/src/`                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Pure domain rule or invariant (`NoteId`, title limit) | Value object / function in `features/<f>/domain.rs` (no trait needed)              |
| Note/group persistence                                | `NoteRepository` port in `ports.rs` + SQLite adapter in `adapters/` (rows private) |
| Schema change                                         | New versioned migration in `persistence/migrations/`; never edit an applied one    |
| AI agent operation                                    | MCP handler in `features/mcp/` calling the existing service                        |
| Blocking SQLite call (synchronous crate)              | Offload to a blocking pool; never block the main thread or async executor          |

## Execution Steps

1. Model domain types and invariants in `domain.rs` without Tauri or SQLite dependencies.
2. Define port traits in `ports.rs` and provide an in-memory fake for service unit tests.
3. Implement use cases in `service.rs` with short lock scopes, transactions, and a `notes-changed` notification after commit.
4. Wire commands in `commands.rs` (and MCP handlers, when they exist) and register exports in `mod.rs`.
5. Run `pnpm run rust:fmt:check`, `pnpm run rust:clippy`, and `pnpm run rust:test`.

## Output Contract

Return:

- Rust module files following `snake_case` (modules/functions) and `UpperCamelCase` (types/traits).
- Verification that locks are not held across `.await`, SQL is parameterized, and `cargo clippy -- -D warnings` passes.

## References

- `../../../.claude/knowledge/architecture-patterns.md` — Layers, ports, and MCP boundary.
- `../../../.claude/rules/state-and-concurrency.md` — State and concurrency rules.
