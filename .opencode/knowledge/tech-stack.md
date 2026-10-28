# Tech Stack

**Technology stack, versions, deterministic quality judges, and development commands for `notacion`.**

---

## 1. Core Technologies

| Layer                   | Technology                             | Version / Edition                                     | Purpose                                                                      |
| ----------------------- | -------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Desktop Shell & IPC** | Tauri                                  | `2`                                                   | Native windowing, webview host, IPC commands, channels, events, capabilities |
| **Local Core Language** | Rust                                   | Edition per `src-tauri/Cargo.toml` (currently `2024`) | Use cases, SQLite persistence, security boundary, MCP tool handling          |
| **Serialization**       | Serde + `serde_json`                   | `1.x`                                                 | Typed JSON across IPC and MCP boundaries                                     |
| **Async Runtime**       | Tokio (via Tauri)                      | `1.x`                                                 | Async command execution and concurrency                                      |
| **Frontend UI**         | React + React DOM                      | `^19.1.0`                                             | Component rendering inside the Tauri webview                                 |
| **Frontend Language**   | TypeScript                             | `~6.0.3` (`strict: true`)                             | Static type checking for UI and IPC client contracts                         |
| **Frontend Bundler**    | Vite + `@vitejs/plugin-react`          | `^8.0.16` / `^6.0.2`                                  | HMR dev server and production SPA bundle                                     |
| **Native Plugins**      | `tauri-plugin-opener`                  | `2.x`                                                 | Controlled external link/file opening                                        |
| **Persistence**         | `rusqlite` (bundled SQLite)            | `0.41`                                                | Local SQLite database, migrations, image BLOBs                               |
| **Markdown editor**     | CodeMirror 6 + `@lezer/markdown` (GFM) | `6.x` / `1.x`                                         | Raw and live-preview editing; raw HTML never rendered                        |

### Decided Technologies

See `business-logic.md` §4 for the full rationale.

| Concern                | Choice                                                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **SQLite access**      | `rusqlite` (feature `bundled`), WAL, `busy_timeout` 5 s, foreign keys ON, `PRAGMA user_version` migrations                                  |
| **Markdown rendering** | Live preview = CodeMirror decorations from the GFM syntax tree; raw HTML stays as source text                                               |
| **Editor**             | CodeMirror 6, per-note Raw/Live toggle (`live` default), debounced autosave (~600 ms)                                                       |
| **MCP server runtime** | Separate stdio process: TypeScript + `@modelcontextprotocol/sdk`, `bun build --compile`, `bun:sqlite`, Tauri sidecar (`bundle.externalBin`) |
| **Image storage**      | BLOBs in SQLite, served via the `notacion-image://` URI scheme                                                                              |
| **Identifiers**        | `uuid` v4 strings                                                                                                                           |

Persistence stays behind the Rust repository port: components never issue SQL. `tauri-plugin-sql` is not used.

---

## 2. Deterministic Quality Judges

| Judge                    | Tool                                   | Scope                                       | Configuration                                                                            |
| ------------------------ | -------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Frontend Formatter**   | Prettier                               | `*.{ts,tsx,js,mjs,json,css,md}`             | `.prettierrc.json`, `.prettierignore`                                                    |
| **Frontend Linter**      | ESLint 9 (Flat Config)                 | `src/**/*.{ts,tsx}`                         | `eslint.config.mjs`                                                                      |
| **Frontend Typecheck**   | TypeScript (`tsc --noEmit`)            | `src/**/*.{ts,tsx}`                         | `tsconfig.json`                                                                          |
| **Frontend Unit Tests**  | Vitest                                 | `src/**/*.test.{ts,tsx}`                    | `vitest.config.ts`                                                                       |
| **Rust Formatter**       | `rustfmt` (`cargo fmt`)                | `src-tauri/**/*.rs`                         | Defaults (no `rustfmt.toml` yet)                                                         |
| **Rust Linter**          | Clippy (`cargo clippy -- -D warnings`) | `src-tauri/**/*.rs`                         | `src-tauri/Cargo.toml`                                                                   |
| **Pre-commit Hook**      | Husky + `lint-staged`                  | Staged files + branch name check            | `.husky/pre-commit`, `package.json`                                                      |
| **Commit Message Judge** | Commitlint + Regex + No-AI check       | Commit message header & body                | `.husky/commit-msg`, `commitlint.config.mjs`                                             |
| **Pre-push & PR Judge**  | Branch + PR contract verifier          | Branch name, PR title, linked issue, checks | `.husky/pre-push`, `scripts/verify-pr-conventions.mjs`, `.github/workflows/pr-judge.yml` |

---

## 3. Command Reference

Use **`pnpm`**.

```bash
# Install dependencies and initialize Husky hooks
pnpm install

# Vite frontend dev server only / full Tauri app in development
pnpm run dev
pnpm run tauri dev

# Build frontend (tsc + vite build) / full Tauri desktop bundle
pnpm run build
pnpm run tauri build
```

### Deterministic Verification Commands

```bash
pnpm run typecheck        # TypeScript typecheck
pnpm run lint             # ESLint check (lint:fix to auto-fix)
pnpm run test             # Vitest unit tests
pnpm run format:check     # Prettier check (format to auto-format)
pnpm run rust:fmt:check   # Rust format check (rust:fmt to auto-format)
pnpm run rust:clippy      # Clippy, warnings denied
pnpm run rust:test        # Rust unit, repository, and contract tests
pnpm run check:pr         # Branch & PR conventions
pnpm run mcp:typecheck    # MCP server typecheck (Bun; installs mcp/ deps first)
pnpm run mcp:test         # MCP server tests (bun test)
pnpm run mcp:build        # Compile src-tauri/binaries/notacion-mcp-<triple> (needed by any cargo build)
pnpm run mcp:smoke        # Build + drive the binary over stdio with the MCP client
pnpm run check            # All deterministic checks (Frontend + MCP + Rust)
```
