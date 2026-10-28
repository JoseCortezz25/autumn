# CLAUDE.md — Project Context for Claude Code

This file is the authoritative context entrypoint for Claude Code when working in `notacion`.

---

## Project Overview

`notacion` is a small local-first desktop notes application built with **Tauri 2 (Rust)** and **React 19 (TypeScript ~6.0 + Vite 8)**. Users create, edit, save, and group Markdown notes; all data lives locally in **SQLite**; a left sidebar lists grouped notes and the main area renders the selected note (including images) in light or dark mode; an **MCP server** lets AI agents manipulate notes and groups.

- **Architecture**: **Modular Monolith by Feature** (`src/features/` + `src-tauri/src/features/`) with **Selective Ports & Adapters** at external Rust boundaries (note/group repository on SQLite, image store, MCP boundary) and **Atomic Design** (`atoms/`, `molecules/`, `organisms/`) for all UI components.
- **Decisions (final)**: SQLite via `rusqlite`, images as BLOBs served through `notacion-image://`, MCP as a separate TypeScript stdio process sharing the database, CodeMirror 6 editor (Raw + Obsidian-style Live preview) with autosave, `.md` export as a copy, optimistic concurrency. See `.claude/knowledge/business-logic.md` §4 and `docs/contracts/notes-contract.md`.

---

## CRITICAL — READ FIRST

Before planning or editing any code, load:

1. **`.claude/knowledge/critical-constraints.md`** — Non-negotiable architectural, IPC, Atomic Design, security, and concurrency guardrails.
2. **Matching `.claude/rules/*.md`** and **`.agents/skills/*/SKILL.md`** for the files/layers you touch.

---

## Core Architectural Rules (Summary)

- **Execution Flow**: `React Organism → Feature Hook → Typed IPC Client → Tauri Command (DTO validation) → Rust Use Case (service.rs) → Port (trait) → Concrete Adapter`. MCP tools enter as another input adapter and call the same use cases.
- **Atomic Design (Mandatory)**: Classify every UI component in `src/shared/ui/` (reused by 2+ features) and `src/features/<feature>/ui/` (1 feature) into `atoms/`, `molecules/`, or `organisms/`.
  - **Atoms & Molecules**: Pure props/callbacks, zero IPC calls, zero store access, no outer margins (`margin`, `top`, `left`).
  - **Organisms**: Connect feature hooks and segmented UI stores to molecules and atoms.
  - **Import direction**: `Organism → Molecule → Atom`. Never import upward.
- **Zero Raw IPC in Views**: Never call `@tauri-apps/api/core` `invoke` or `listen` inside components. Encapsulate IPC in `src/features/<feature>/api/<feature>-client.ts` via `src/shared/ipc/client.ts`.
- **Intent-Driven Commands**: Use specific `snake_case` commands (`list_notes`, `create_note`, `move_note_to_group`). Universal gateways (`execute`, `exec_sql`) are forbidden, for UI commands and MCP tools alike.
- **Three Distinct Models**: Keep IPC DTOs (`#[serde(rename_all = "camelCase")]`), Rust domain models, and SQLite persistence rows separate. Return `Result<TDto, AppErrorDto>`.
- **Four-Tier Boundary Validation**: Validate **Shape**, **Limits** (content/title/image size), **Invariants** (note exists, referenced group exists), and **Authority** (command granted to the window, MCP limited to declared tools, images only from app-managed storage) in Rust.
- **Single State Authority**: Rust owns all persisted data (notes, groups, images, theme preference) through SQLite. React owns presentation state (`useState` or single-capability `*.store.ts`). Never hold a `MutexGuard` across `.await`.
- **English-Only Identifiers & i18n Copy**: 100% English identifiers in TS and Rust (`kebab-case` TS files, `snake_case` Rust modules/commands, `PascalCase` components/types). Externalize all UI strings in `messages.ts`; never hardcode sample note data.

---

## Knowledge Base Map (`.claude/knowledge/`)

| Document                                                                                   | When to Reach For It                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [`.claude/knowledge/critical-constraints.md`](.claude/knowledge/critical-constraints.md)   | **Always first** — non-negotiable rules & verification checklist                      |
| [`.claude/knowledge/architecture-patterns.md`](.claude/knowledge/architecture-patterns.md) | Designing features, IPC commands, events, MCP boundary, dependency matrix             |
| [`.claude/knowledge/file-structure.md`](.claude/knowledge/file-structure.md)               | Creating files/folders, checking naming conventions across TS & Rust                  |
| [`.claude/knowledge/business-logic.md`](.claude/knowledge/business-logic.md)               | Implementing `Note`, `Group`, `ImageAsset`, `ThemeMode`, MCP tools, or open questions |
| [`.claude/knowledge/tech-stack.md`](.claude/knowledge/tech-stack.md)                       | Commands, deterministic judges, dependencies, pending technology decisions            |

---

## Coding Rules (`.claude/rules/`)

| Rule File                                                                    | Applies To                               | Enforces                                                                                           |
| ---------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`atomic-design.md`](.claude/rules/atomic-design.md)                         | `src/**/*.{ts,tsx}`                      | Mandatory `Atom → Molecule → Organism` classification, import direction, prop boundaries           |
| [`code-quality.md`](.claude/rules/code-quality.md)                           | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | Strict TS (no `any`, named exports), Rust Clippy (`-D warnings`), no `.unwrap()` on fallible paths |
| [`naming-conventions.md`](.claude/rules/naming-conventions.md)               | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | Casing and suffixes across TS, React, Rust, IPC commands, MCP tools, Serde JSON, and events        |
| [`naming-language.md`](.claude/rules/naming-language.md)                     | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | 100% English source-code identifiers and filenames                                                 |
| [`folder-structure.md`](.claude/rules/folder-structure.md)                   | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | Feature-modular layout in `src/features/` & `src-tauri/src/features/`, no generic `utils/`         |
| [`ipc-and-contracts.md`](.claude/rules/ipc-and-contracts.md)                 | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | DTO/domain/persistence separation, Serde `camelCase`, 4-tier validation, `AppErrorDto`, events     |
| [`security-and-capabilities.md`](.claude/rules/security-and-capabilities.md) | `src-tauri/**/*`, `src/**/*.{ts,tsx}`    | Custom command ACLs, parameterized SQL, MCP exposure, Markdown sanitization, CSP, image paths      |
| [`state-and-concurrency.md`](.claude/rules/state-and-concurrency.md)         | `src/**/*.{ts,tsx}`, `src-tauri/**/*.rs` | State authority, idempotent `unlisten`, Tokio lock hygiene, transactional SQLite writes            |
| [`text-management.md`](.claude/rules/text-management.md)                     | `src/**/*.{ts,tsx}`                      | `messages.ts` & `src/shared/i18n/`, zero hardcoded UI copy or sample data                          |

---

## Available Skills (`.agents/skills/`)

| Skill                  | Trigger / Purpose                                                                               | Path                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `atomic-design`        | Classify, create, or split UI components into `atoms/`, `molecules/`, `organisms/`              | [`.agents/skills/atomic-design/SKILL.md`](.agents/skills/atomic-design/SKILL.md)               |
| `tauri-ipc-command`    | Create end-to-end typed Tauri 2 IPC commands, DTOs, events, and TS clients                      | [`.agents/skills/tauri-ipc-command/SKILL.md`](.agents/skills/tauri-ipc-command/SKILL.md)       |
| `tauri-security-audit` | Audit capabilities, ACLs, SQL safety, Markdown/CSP, image paths, and MCP exposure               | [`.agents/skills/tauri-security-audit/SKILL.md`](.agents/skills/tauri-security-audit/SKILL.md) |
| `rust-tauri-core`      | Build modular Rust features, ports/adapters, SQLite repository, MCP handlers, Tokio concurrency | [`.agents/skills/rust-tauri-core/SKILL.md`](.agents/skills/rust-tauri-core/SKILL.md)           |
| `react-19`             | React 19 patterns, IPC listener cleanup, note selection, theme, segmented stores                | [`.agents/skills/react-19/SKILL.md`](.agents/skills/react-19/SKILL.md)                         |
| `typescript`           | Strict TypeScript, `as const` types, discriminated unions, type guards, zero `any`              | [`.agents/skills/typescript/SKILL.md`](.agents/skills/typescript/SKILL.md)                     |
| `commit-conventions`   | Format commits, branch names, and PR descriptions to pass deterministic judges                  | [`.agents/skills/commit-conventions/SKILL.md`](.agents/skills/commit-conventions/SKILL.md)     |
| `naming-language`      | Enforce 100% English source-code identifiers across TypeScript and Rust                         | [`.agents/skills/naming-language/SKILL.md`](.agents/skills/naming-language/SKILL.md)           |

---

## Hooks & Deterministic Judges

- **`.claude/settings.json`**: Runs `block-dangerous-commands.mjs` on `PreToolUse` and `format-and-lint.mjs` on `PostToolUse`.
- **`.husky/pre-commit`**, **`.husky/commit-msg`**, **`.husky/pre-push`**, and **`scripts/verify-pr-conventions.mjs`**: Enforce Prettier, ESLint, `rustfmt`, `clippy`, TypeScript, branch naming, Conventional Commits, and PR body contracts.
