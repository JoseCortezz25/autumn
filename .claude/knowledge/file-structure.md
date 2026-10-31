# File Structure Conventions

**Rules for directory layout, file naming, Rust/TypeScript module conventions, and Atomic Design placement in `notacion`.**

---

## 1. Project Directory Tree (Target Incremental Layout)

Create folders only as features are implemented—never pre-create empty directory trees.

```text
notacion/
├── src/                                  # React 19 + TypeScript Frontend
│   ├── main.tsx                          # React entrypoint
│   ├── App.tsx                           # Root view / transitional shell
│   ├── app/
│   │   ├── app-root.tsx                  # UI composition, theme, i18n context
│   │   ├── app-shell.tsx                 # Window regions: title bar, rail, panel, main
│   │   └── ui/organisms/                 # app-title-bar (macOS overlay row with tabs), app-rail
│   ├── features/                         # Modular feature slices
│   │   ├── notes/
│   │   │   ├── api/
│   │   │   │   ├── note-client.ts        # Typed IPC calls for notes
│   │   │   │   └── note.contracts.ts     # Feature DTO types
│   │   │   ├── hooks/
│   │   │   │   ├── use-note-list.ts      # Sidebar summaries + search
│   │   │   │   ├── use-note-document.ts  # Open note, autosave, conflicts
│   │   │   │   └── use-notes-changed.ts  # notes-changed subscription
│   │   │   ├── model/
│   │   │   │   ├── note-sections.ts      # Grouping/sorting selectors
│   │   │   │   └── note-document.ts      # Pure editor state machine
│   │   │   ├── messages.ts               # Feature i18n messages
│   │   │   └── ui/
│   │   │       ├── atoms/
│   │   │       ├── molecules/
│   │   │       │   ├── note-list-item.tsx
│   │   │       │   ├── markdown-editor.tsx   # CodeMirror 6 (raw/live) + image paste
│   │   │       └── organisms/
│   │   │           ├── note-sidebar.tsx
│   │   │           └── note-workspace.tsx # Title, Raw/Live toggle, autosave, export
│   │   ├── groups/
│   │   │   ├── api/group-client.ts
│   │   │   ├── hooks/use-groups.ts
│   │   │   └── ui/
│   │   │       ├── molecules/group-header.tsx
│   │   │       └── organisms/create-group-dialog.tsx
│   │   └── theme/
│   │       ├── api/theme-client.ts
│   │       ├── hooks/use-theme.ts
│   │       └── ui/molecules/theme-cycle-button.tsx
│   │   └── tabs/                         # Main-area tabs + split view (presentation state)
│   │       ├── model/tab-layout.ts       # Pure reducer (notes-only tabs, loose note), localStorage validation
│   │       ├── hooks/use-tab-layout.ts   # useReducer + persistence
│   │       └── ui/                       # atoms/split-divider, molecules/tab-strip
│   └── shared/                           # Cross-cutting frontend primitives (2+ features)
│       ├── ipc/
│       │   ├── client.ts                 # Thin invoke/listen wrapper & error normalizer
│       │   └── contracts.ts              # Shared error DTOs (AppErrorDto)
│       ├── i18n/
│       │   └── messages.ts               # Shared UI copy
│       └── ui/
│           ├── atoms/                    # button.tsx, icon.tsx, input.tsx
│           ├── molecules/                # dialog.tsx, popover.tsx
│           ├── organisms/
│           └── layout/                   # window region primitives
│
├── src-tauri/                            # Rust Local Core (Tauri 2)
│   ├── Cargo.toml
│   ├── build.rs                          # Tauri build & AppManifest commands
│   ├── tauri.conf.json
│   ├── capabilities/
│   │   └── default.json                  # Window capabilities
│   ├── permissions/                      # Custom command ACL permissions
│   ├── src/
│   │   ├── main.rs                       # Minimal binary entry
│   │   ├── lib.rs                        # Composition, state registration, generate_handler!
│   │   ├── app_state.rs                  # Long-lived managed services container
│   │   ├── app_menu.rs                   # macOS menu without the Cmd+W close accelerator
│   │   ├── ipc/
│   │   │   ├── mod.rs
│   │   │   └── error.rs                  # AppErrorDto and error mapping
│   │   ├── persistence/
│   │   │   ├── mod.rs                    # Connection setup (WAL, pragmas)
│   │   │   ├── change_watcher.rs         # PRAGMA data_version polling → notes-changed
│   │   │   └── migrations/               # Versioned migrations (PRAGMA user_version)
│   │   └── features/
│   │       ├── mod.rs
│   │       ├── notes/
│   │       │   ├── mod.rs
│   │       │   ├── commands.rs           # #[tauri::command] entrypoints
│   │       │   ├── dto.rs                # Serde camelCase DTOs
│   │       │   ├── service.rs            # Use cases (shared with MCP)
│   │       │   ├── domain.rs             # Note, NoteId, MarkdownContent, invariants
│   │       │   ├── ports.rs              # NoteRepository trait
│   │       │   └── adapters/
│   │       │       ├── mod.rs
│   │       │       └── sqlite.rs         # SQLite repository (rusqlite)
│   │       ├── groups/                   # Same shape as notes/
│   │       ├── images/                   # ImageStore port + SQLite BLOB adapter + URI scheme
│   │       └── theme/                    # Theme preference (settings table)
│   └── tests/                            # Rust integration, repository & contract tests
│
├── mcp/                                  # MCP stdio server (Bun + TypeScript + bun:sqlite), own package
│   ├── src/
│   │   ├── index.ts                      # Entry: resolve DB path, open, check user_version, serve stdio
│   │   ├── db/                           # connection.ts (pragmas, version check), database-path.ts
│   │   ├── shared/                       # contract.ts (limits), app-error.ts, text-rules.ts, logger.ts
│   │   ├── features/{notes,groups}/      # *-domain.ts (contract validation), *-repository.ts, *-service.ts
│   │   └── tools/                        # MCP tool registration (thin adapters over services)
│   ├── test/                             # bun test; temp DBs built from the Rust migration .sql files
│   └── scripts/                          # build.ts (sidecar binary), smoke.ts (stdio end-to-end)
├── src-tauri/binaries/                   # notacion-mcp-<target-triple> sidecar (built, gitignored)
├── docs/contracts/notes-contract.md      # Shared limits/invariants for the app and MCP
└── docs/contracts/notes-contract.json    # Machine-readable limits asserted by Rust and MCP tests
```

---

## 2. File & Symbol Naming Table

| Element                             | Convention                       | Valid Example                                     | Invalid Example                           |
| ----------------------------------- | -------------------------------- | ------------------------------------------------- | ----------------------------------------- |
| **TS/TSX folders & files**          | `kebab-case`                     | `note-sidebar.tsx`, `use-note.ts`                 | `NoteSidebar.tsx`, `useNote.ts`           |
| **React Components & TS Types**     | `PascalCase`                     | `NoteSidebar`, `NoteDto`, `CreateNoteRequest`     | `noteSidebar`, `INoteDto`, `NoteDtoModel` |
| **TS functions & variables**        | `camelCase`                      | `createNote`, `selectedNoteId`                    | `create_note`, `SelectedNoteId`           |
| **TS boolean variables**            | `is/has/should/can` prefix       | `isSaving`, `hasError`, `canDelete`               | `saving`, `error`                         |
| **TS event handlers**               | `handle*` (impl) / `on*` (props) | `handleSelectNote`, `onSelectNote`                | `selectNote`                              |
| **Zustand UI stores**               | `{capability}.store.ts`          | `sidebar.store.ts`, `note-selection.store.ts`     | `app.store.ts`, `globalStore.ts`          |
| **Rust modules, functions, fields** | `snake_case`                     | `app_state.rs`, `create_note`, `note_id`          | `appState.rs`, `createNote`, `noteId`     |
| **Rust structs, enums, traits**     | `UpperCamelCase`                 | `NoteDto`, `NoteRepository`, `ThemeMode`          | `note_dto`, `INoteRepository`             |
| **Rust & TS constants**             | `SCREAMING_SNAKE_CASE`           | `MAX_NOTE_CONTENT_BYTES`, `MAX_GROUP_NAME_CHARS`  | `maxNoteContentBytes`                     |
| **Tauri IPC commands**              | `snake_case` (verb + intent)     | `list_notes`, `create_note`, `move_note_to_group` | `execute`, `getNotes`, `execSql`          |
| **JSON DTO fields (Serde)**         | `camelCase`                      | `noteId`, `groupId`, `updatedAt`                  | `note_id`, `NoteID`                       |
| **Public error codes**              | `snake_case`                     | `not_found`, `validation_failed`                  | `ERR_NOT_FOUND`, `NotFound`               |
| **Tauri application events**        | `kebab-case`                     | `notes-changed`, `theme-changed`                  | `NOTES_CHANGED`, `notesChanged`           |

---

## 3. Import & Visibility Rules

1. **No Barrel Files (`index.ts`) in Frontend**: Import from the concrete file (`import { Button } from '@/shared/ui/atoms/button'`) to avoid circular dependencies.
2. **Rust Module Encapsulation**: In `features/<feature>/mod.rs`, expose only what `lib.rs` or sibling modules need (`pub mod commands;`). Keep helpers and adapter details `pub(crate)` or private.
3. **No Generic `utils/` Folder**: Name helpers by responsibility (`error_mapping.rs`, `markdown_sanitizer.ts`, `format-timestamp.ts`).
