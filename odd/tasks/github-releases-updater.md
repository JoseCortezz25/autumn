# Feature: GitHub Releases Distribution & Tauri 2 Auto-Updater

- **Branch**: `feat/github-releases-updater`
- **Repository**: `JoseCortezz25/autumn`
- **Risk**: Item 2 (security: capabilities, `build.rs` ACL, `tauri.conf.json` updater endpoint/pubkey), Item 5 (delivery/environment: GitHub Releases CI workflow, Cargo dependency `tauri-plugin-updater`)

## Specs

- **S1**: Enable GitHub Releases distribution for `JoseCortezz25/autumn` with a cross-platform GitHub Actions workflow building macOS (arm64 + x64), Windows (x64), and Linux (`.deb`, `.AppImage`) installers and publishing them to a draft GitHub Release with signed updater artifacts and `latest.json`.
- **S2**: Integrate Tauri 2 auto-updater (`tauri-plugin-updater`) in the Rust backend (`src-tauri/src/features/updates/`) with intent-driven commands (`get_updater_info`, `check_for_update`, `install_update`), `camelCase` DTOs, safe handling when `pubkey` is not yet configured, download progress events, graceful finalization of any active meeting recording before `app.restart()`, and strict ACL scoping to the `main` window only (`build.rs` + `capabilities/default.json`).
- **S3**: Add macOS application menu item `"Check for Updates…"` in `src-tauri/src/app_menu.rs` emitting a typed event to the `main` window.
- **S4**: Implement the frontend updates feature (`src/features/updates/`) following Atomic Design and zero-raw-IPC rules: typed IPC client, `useAppUpdater` hook (silent check on launch when configured, manual check, install with progress + idempotent `unlisten`), pure `UpdateSection` molecule integrated into `SettingsDialog`, non-intrusive update-available toast in `AppShell`, and Command Palette `"Check for updates"` action, with all copy in English `messages.ts`.
- **S5**: Document the one-time signing keypair setup (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `plugins.updater.pubkey`) and release publishing flow in `docs/releases.md` and `README.md`.

## Tasks

- [x] **T1** (S2, S3) | Route: inline | Rust `updates` feature, `tauri-plugin-updater` wiring, `tauri.conf.json`, `tauri.release.conf.json`, `build.rs`, `capabilities/default.json`, `app_menu.rs`, and Rust unit/serialization tests | Commit: `999a60a`
- [x] **T2** (S4) | Route: inline | Frontend `src/features/updates/` IPC client, hook, `UpdateSection` molecule, `SettingsDialog` / `AppShell` / Command Palette integration, and Vitest tests | Commit: `1b812d0`
- [x] **T3** (S1, S5) | Route: inline | `.github/workflows/release.yml`, `docs/releases.md`, and `README.md` release instructions | Commit: final slice
- [x] **T4** (S1-S5) | Route: delegated verifier | Full checks (`typecheck`, `lint`, `format:check`, Vitest, `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` 513/513, `pnpm release:check`) + independent security/spec verification and fix re-check | Commit: verified

## Log

- **L1**: User request: "Pues intentemos con Github releases entonnces, en un uno worktree ttrabajemos sobre las cosas que nos faltan" + T3 Code handoff: "Continue in the new worktree on branch feat/github-releases-updater: inspect the repo (scripts, workflows, tauri.conf.json, Cargo.toml, capabilities, build.rs, src-tauri/src/lib.rs, frontend settings/menu) to plan and implement GitHub Releases distribution + Tauri 2 auto-updater (tauri-plugin-updater + tauri-plugin-process) for Autumn (JoseCortezz25/autumn). Follow AGENTS.md and ODD protocol."
- **L2**: Independent verifier audit passed S3/S4/S5, Security (Risk item 2), and Architecture, and flagged 3 blocking items that were fixed and re-verified: (1) `tauri-action@v1` uses `uploadUpdaterJson: true` instead of `includeUpdaterJson: true`; (2) `createUpdaterArtifacts: true` moved to `src-tauri/tauri.release.conf.json` so local/PR builds never fail without `TAURI_SIGNING_PRIVATE_KEY`; (3) `install_update` timeout raised to 600s (`UPDATE_INSTALL_TIMEOUT`), plus `pendingEdits.flushAll()` and Settings opening on toast Update click.
