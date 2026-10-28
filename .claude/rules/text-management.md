---
paths: src/**/*.{ts,tsx}
---

# Text Management & Internationalization (i18n)

All user-facing text in `notacion` must be externalized to support internationalization (`i18n`) and prevent hardcoded strings in components.

---

## 1. Zero Hardcoded UI Copy or Sample Data

- **NEVER** hardcode UI labels, button text, empty states, or error descriptions inside JSX.
- **NEVER** ship sample note titles, group names, or Markdown from mockups as production constants. Notes and groups come from IPC.

---

## 2. Message Organization by Scope

### Shared Cross-Feature Messages (`src/shared/i18n/messages.ts`)

Contains generic actions, common statuses, app chrome labels (sidebar, theme toggle), and translations for the public IPC error codes.

```ts
// src/shared/i18n/messages.ts
export const sharedMessages = {
  actions: {
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    retry: 'Retry'
  },
  errors: {
    validation_failed: 'The request contains invalid data.',
    not_found: 'The requested item no longer exists.',
    permission_denied: 'This operation is not permitted.',
    storage_error: 'The note could not be saved. Please try again.',
    internal_error: 'An unexpected internal error occurred.'
  }
} as const;
```

The module should expose typed accessors (for example `getSharedMessages()` and `getSharedErrorMessage(code)`) keyed by the `snake_case` error codes emitted by the Rust `AppErrorDto`; read copy through them instead of indexing the literal directly.

### Feature Messages (`src/features/<feature>/messages.ts`)

Each feature encapsulates its own copy with `as const` and functions for dynamic interpolation (never string concatenation in JSX):

```ts
// src/features/notes/messages.ts
export const noteMessages = {
  sidebar: {
    newNote: 'New note',
    deleteNote: 'Delete note'
  },
  emptyState: 'Select a note or create a new one.',
  untitled: 'Untitled',
  noteCount: (count: number) => `${count} notes`
} as const;
```
