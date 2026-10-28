# notacion

A small local-first desktop notes app. Write Markdown notes, organize them in
groups, paste images, and switch between light and dark mode. Everything is
stored locally in a single SQLite file. An MCP server lets AI agents read and
edit your notes.

Built with Tauri 2 (Rust, `rusqlite`) and React 19 (TypeScript, Vite).

## Development

Requirements: Node 22 + pnpm, Rust (stable), and [Bun](https://bun.sh) (for the
MCP server).

```bash
pnpm install
pnpm mcp:build       # once after cloning: the Rust build needs the MCP sidecar binary
pnpm tauri dev       # run the app
pnpm tauri build     # desktop bundle (also builds the MCP sidecar)
```

Checks:

```bash
pnpm check           # format, lint, typecheck (UI + MCP), MCP tests, rustfmt, clippy
pnpm test            # UI unit tests (Vitest)
pnpm rust:test       # Rust tests
pnpm mcp:smoke       # MCP end-to-end over stdio
```

## Project map

- `src/` — React UI (feature modules, Atomic Design).
- `src-tauri/` — Rust core: use cases, validation, SQLite schema and migrations.
- `mcp/` — MCP stdio server for AI agents. See [`mcp/README.md`](mcp/README.md).
- `docs/contracts/notes-contract.md` — rules every writer of the database enforces.
- `CLAUDE.md`, `RULES.md`, `.claude/knowledge/` — engineering conventions.
