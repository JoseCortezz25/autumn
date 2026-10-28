---
paths: src/**/*.{ts,tsx}, src-tauri/**/*.rs
---

# Naming Conventions

Standardized nomenclature across TypeScript, React, Rust, and Tauri IPC boundaries.

---

## 1. Cross-Layer Naming Matrix

| Artifact                        | Convention                                         | Valid Example                                          | Invalid Example                          |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------- |
| **Directories (TS & Rust)**     | `kebab-case` (TS) / `snake_case` (Rust)            | `src/features/notes/`, `src-tauri/src/features/notes/` | `src/features/NoteManager/`              |
| **React Component Files**       | `kebab-case.tsx`                                   | `note-sidebar.tsx`, `group-header.tsx`                 | `NoteSidebar.tsx`, `groupHeader.tsx`     |
| **React Components**            | `PascalCase` (named export)                        | `export function NoteSidebar()`                        | `export default function noteSidebar()`  |
| **Component Props**             | `{ComponentName}Props`                             | `interface NoteSidebarProps`                           | `INoteSidebarProps`, `Props`             |
| **React Hook Files**            | `use-{name}.ts`                                    | `use-notes.ts`, `use-groups.ts`                        | `useNotes.ts`, `notes.hook.ts`           |
| **Frontend IPC Clients**        | `{feature}-client.ts`                              | `note-client.ts`, `group-client.ts`                    | `noteService.ts`, `backendService.ts`    |
| **Frontend Contracts**          | `{feature}.contracts.ts`                           | `note.contracts.ts`, `group.contracts.ts`              | `NoteResponseDtoModel.ts`                |
| **Zustand UI Stores**           | `{capability}.store.ts`                            | `sidebar.store.ts`, `note-selection.store.ts`          | `app.store.ts`, `global.store.ts`        |
| **Boolean Variables (TS)**      | `is`, `has`, `should`, `can` prefix                | `isSaving`, `hasError`, `canDelete`                    | `saving`, `error`, `deletable`           |
| **Event Handlers (TS)**         | `handle*` (impl), `on*` (prop)                     | `handleDeleteNote`, `onDeleteNote`                     | `deleteNoteClick`                        |
| **Rust Modules & Functions**    | `snake_case`                                       | `app_state.rs`, `create_note`, `delete_group`          | `appState.rs`, `createNote`              |
| **Rust Structs, Enums, Traits** | `UpperCamelCase`                                   | `CreateNoteRequest`, `NoteDto`, `NoteRepository`       | `create_note_request`, `INoteRepository` |
| **Constants (TS & Rust)**       | `SCREAMING_SNAKE_CASE`                             | `MAX_NOTE_CONTENT_BYTES`, `MAX_GROUP_NAME_CHARS`       | `maxNoteContentBytes`                    |
| **Tauri IPC Commands**          | `snake_case` (verb + intent)                       | `list_notes`, `create_note`, `move_note_to_group`      | `execute`, `execSql`, `getNotes`         |
| **MCP Tools**                   | `snake_case` (verb + intent)                       | `list_notes`, `create_note`, `list_groups`             | `query`, `mutate`, `exec_sql`            |
| **JSON DTO Fields**             | `camelCase` (`#[serde(rename_all = "camelCase")]`) | `noteId`, `groupId`, `updatedAt`                       | `note_id` in JSON                        |
| **Public Error Codes**          | `snake_case`                                       | `validation_failed`, `not_found`                       | `ERR_VALIDATION`, `NotFoundError`        |
| **Application Events**          | `kebab-case`                                       | `notes-changed`, `theme-changed`                       | `notesChanged`, `NOTES_CHANGED`          |

---

## 2. Semantic Domain Naming Rules

- **Use domain-meaningful identifiers, not UI positions**: Name fields `noteId` or `groupId`, never `selectedCardId` or `leftPanelValue`.
- **Avoid stacked suffixes**: Use `CreateNoteRequest`, `NoteDto`, and `Note` (domain), `NoteRow` (persistence). Never write `NoteResponseDtoModel` or `backendService`.
