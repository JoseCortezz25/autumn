# RULES.md — `notacion` Quick-Reference Engineering Card

Fast reference for `notacion` non-negotiable conventions.
Full detail in `.claude/rules/` (`.opencode/rules/`) and `.claude/knowledge/critical-constraints.md`.

---

## 1. Architecture & Boundaries

- **Modular Monolith by Feature**: Organize code under `src/features/<feature>/` (React) and `src-tauri/src/features/<feature>/` (Rust): `notes`, `groups`, `images`, `theme`, `mcp`.
- **Selective Ports & Adapters**: Introduce traits in `ports.rs` only for external boundaries (note/group repository on SQLite, image store). MCP is an input adapter calling the same use cases as the UI.
- **Strict IPC Flow**: `UI Organism → Feature Hook → Typed IPC Client → Tauri Command → Rust Service → Port → Adapter`.
- **No Raw IPC in Components**: Never import `invoke` or `listen` inside `.tsx` components.
- **Final decisions** (SQLite via `rusqlite`, image BLOBs + `notacion-image://`, separate MCP process, CodeMirror 6 editor (Raw + Obsidian-style Live preview) with autosave, `.md` export as a copy, optimistic concurrency): see `business-logic.md` §4 and `docs/contracts/notes-contract.md`.

---

## 2. Atomic Design (UI Components)

- Mandatory classification for all components in `src/shared/ui/` (2+ features) and `src/features/<feature>/ui/` (1 feature):
  - **Atoms (`atoms/`)**: Pure props, single element/primitive, zero hooks/stores/IPC, no outer `margin`/`top`/`left`.
  - **Molecules (`molecules/`)**: 2+ atoms working together, local UI state (`useState`/`useRef`) only, props down & events up, zero stores/IPC.
  - **Organisms (`organisms/`)**: Self-contained product sections (`NoteSidebar`, `NoteView`, `NoteEditor`, `CreateGroupDialog`), connect feature hooks and segmented stores to molecules/atoms.
- Import direction: `Organism → Molecule → Atom`. Never import upward.

---

## 3. Naming & Language

- **100% English identifiers** across TypeScript and Rust.
- **TS/React**: `kebab-case.tsx` files, `PascalCase` components & types, `camelCase` functions/vars, `use-*.ts` hooks, `*.store.ts` stores, `is/has/should/can` booleans, `handle*` / `on*` events, named exports only.
- **Rust**: `snake_case` modules/functions/fields, `UpperCamelCase` structs/enums/traits, `SCREAMING_SNAKE_CASE` constants.
- **Tauri IPC & MCP**: `snake_case` intent-driven command/tool names (`create_note`, `move_note_to_group`), `camelCase` JSON fields via `#[serde(rename_all = "camelCase")]`, `snake_case` error codes (`not_found`), `kebab-case` events (`notes-changed`).

---

## 4. Security, State & Concurrency

- **4-Tier Validation**: Validate **Shape**, **Limits**, **Invariants** (note/group exists), and **Authority** (window capability, declared MCP tools, app-managed image storage) in Rust.
- **Untrusted Content**: Parameterized SQL only; sanitize rendered Markdown; explicit CSP; never log full note content.
- **Single Authority**: Rust owns all persisted data in SQLite (notes, groups, images, theme preference); React owns presentation state.
- **Concurrency**: Never hold a synchronous `MutexGuard` across `.await`. One transaction per mutation. Clean up IPC listeners idempotently (`unlisten`).

---

## 5. Git, Commits & PR Judges

- **Branch naming**: `^(feat|fix|chore|docs|style|refactor|perf|test|build|ci|revert)\/[a-z0-9._-]+$`
- **Commit messages**: `<type>(<scope>): <imperative description>` (`<= 100` chars, no period, **never** `Co-Authored-By`).
- **PR Contract**: Conventional Commit title + `.github/PULL_REQUEST_TEMPLATE.md` with `Closes #N` + passing `pnpm run check` and `pnpm run check:pr`.
