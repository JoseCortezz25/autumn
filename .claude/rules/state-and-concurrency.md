---
paths: src/**/*.{ts,tsx}, src-tauri/**/*.rs
---

# State Management, Concurrency & Lifecycle

Each piece of state in `notacion` has exactly **one authoritative owner**.

---

## 1. State Ownership Matrix

| State Category                              | Authoritative Owner        | Where It Lives                             | Rules                                                                                                                       |
| ------------------------------------------- | -------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| **Notes, Groups, Images, Theme Preference** | Rust Local Core            | SQLite via the repository adapter          | Single source of truth; queried via IPC snapshot on mount and after `notes-changed`                                         |
| **Database Connection(s)**                  | Rust Local Core            | `src-tauri/src/app_state.rs`               | Owned by the repository adapter; never shared with the webview                                                              |
| **Shared Ephemeral UI State**               | Segmented UI Store         | `src/features/<feature>/stores/*.store.ts` | One store per UI capability (`sidebar.store.ts`, `note-selection.store.ts`); universal stores (`useAppStore`) are forbidden |
| **Local Component UI State**                | React Component / Molecule | `useState` / `useRef`                      | Unsent edit buffer, popover open state, hovered item                                                                        |

---

## 2. Frontend Concurrency & Subscription Hygiene

1. **Selection Reconciliation**: When the selected note is deleted (by the UI or via MCP), clear the selection and show the empty state; never auto-select another note.
2. **Stale Response Rejection**: Tag async requests with the originating `noteId`/request token and discard responses that arrive after the selection changed.
3. **Idempotent Listener Cleanup**: Every `listen()` subscription must have a clear owner and call `unlisten()` on unmount. If the component unmounts before `listen()` resolves, call the returned `unlisten` immediately upon resolution.
4. **Minimal `useEffect`**: Trigger IPC actions from event handlers (`handle*`). Reserve `useEffect` for external subscriptions and cleanup; compute derived values during render.
5. **Unsaved Edits**: Autosave is debounced (~600 ms) and flushed on blur, mode switch, note switch/unmount, and window close/hide; the title is saved only on commit (blur, Enter, switch, close). Never drop an unsent edit buffer silently.

---

## 3. Rust Concurrency & Persistence

1. **Never Hold a `MutexGuard` Across `.await`**: Extract or clone state under a short lock, drop the guard, `.await` the I/O, and re-lock briefly to reconcile.
2. **Avoid a Single Global Mutex**: Partition managed state by responsibility (repository, image store, preferences).
3. **Blocking Work off the Async Executor**: If the chosen SQLite crate is synchronous, run queries on a blocking pool (`spawn_blocking`); never block the main thread.
4. **Transactional Mutations**: Each use case that writes runs in one SQLite transaction; failures roll back and surface as `storage_error`.
5. **Multi-Writer Safety**: The MCP process shares the SQLite file. Rely on WAL, `busy_timeout` (5 s), and optimistic concurrency (`notes.version`, `conflict`). Do not assume a single writer.
