# autumn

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
pnpm test:e2e        # UI end-to-end on the Windows and Linux browser engines
```

See [`docs/testing-cross-platform.md`](docs/testing-cross-platform.md) for the
end-to-end setup and what CI runs on Linux and Windows.

### Linux builds

The desktop app builds on Ubuntu/Debian, Fedora and Arch Linux. Install the
[Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/#linux) for
your distribution, or let the script install them (it uses `sudo` when needed):

```bash
scripts/build-linux.sh --install-deps
```

It builds the distro-native packages by default: `.deb` plus AppImage on
Ubuntu/Debian, `.rpm` on Fedora, and an AppImage on Arch. Pass `--bundles` to
choose targets yourself, or `--no-bundle` to only compile. GitHub Actions runs
the same script in all three distributions on every pull request.

## Releases

Fetch the full Git history and tags from the upstream repository. From an
up-to-date branch, run:

```bash
git fetch origin --tags
pnpm release v0.5.0 --dry-run   # Preview the new changelog section
pnpm release v0.5.0            # Update manifests and CHANGELOG.md
pnpm release:check             # Test the release command
```

The command synchronizes the app, Tauri, Rust, Cargo lockfile, and MCP versions.
It uses the highest reachable stable version tag for the changelog and omits
merge commits. Use `--since=<ref>` to select a known ancestor explicitly
when there is a previous local release but no tag.

Review the changes in a PR. After it is merged into `main`, tag the commit
(`git tag v0.5.0 && git push origin v0.5.0`) to trigger `.github/workflows/release.yml`,
which builds macOS, Windows, and Linux installers plus signed updater artifacts
(`latest.json`) into a draft GitHub Release. See [`docs/releases.md`](docs/releases.md)
for the one-time updater signing key setup and publishing checklist.

You can also create a changelog-only draft release manually with
`pnpm release v0.5.0 --draft` from a clean, synced `main`.

## Project map

- `src/` — React UI (feature modules, Atomic Design).
- `src-tauri/` — Rust core: use cases, validation, SQLite schema and migrations.
- `mcp/` — MCP stdio server for AI agents. See [`mcp/README.md`](mcp/README.md).
- `docs/contracts/notes-contract.md` — rules every writer of the database enforces.
- `CLAUDE.md`, `RULES.md`, `.claude/knowledge/` — engineering conventions.

## License & Code Signing

Autumn is open-source software licensed under the [MIT License](LICENSE).

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org). See
[`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md) for details on signed
artifacts, maintainer roles, and privacy guarantees.
