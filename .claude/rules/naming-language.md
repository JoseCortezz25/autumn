---
paths: src/**/*.{ts,tsx}, src-tauri/**/*.rs
---

# Naming Language — English Only

**All source-code identifiers in TypeScript and Rust MUST be written in English. No exceptions.**

---

## 1. Mandatory Rule

Every identifier in source code—variables, functions, methods, structs, enums, traits, interfaces, types, props, hooks, commands, and file names—must be in English:

```ts
// ❌ Forbidden
const notaSeleccionada = getNote();
function crearNota() {}

// ✅ Correct
const selectedNote = getNote();
function createNote() {}
```

```rust
// ❌ Forbidden
pub struct CrearNotaRequest {
    pub grupo_id: String,
}

// ✅ Correct
pub struct CreateNoteRequest {
    pub group_id: String,
}
```

---

## 2. Forbidden Spanish Identifiers

| Forbidden in Code                            | Use Instead                                     |
| -------------------------------------------- | ----------------------------------------------- |
| `nota`                                       | `note`                                          |
| `grupo`                                      | `group`                                         |
| `contenido`                                  | `content`                                       |
| `titulo`                                     | `title`                                         |
| `imagen`                                     | `image`                                         |
| `tema` / `modoOscuro`                        | `theme` / `darkMode`                            |
| `barraLateral`                               | `sidebar`                                       |
| `datos` / `lista` / `estado`                 | `data` / `list` / `state` or `status`           |
| `obtener` / `crear` / `guardar` / `eliminar` | `get` or `fetch` / `create` / `save` / `delete` |

---

## 3. Scope of This Rule

- **Source code identifiers & file names**: 100% English.
- **String literals in logic (status codes, event names, error codes)**: 100% English (`not_found`, `notes-changed`).
- **UI copy / labels**: Externalized in `messages.ts` / `src/shared/i18n/` (where Spanish or other locales are product data, not code identifiers).
- **Note content**: User data; any language.
