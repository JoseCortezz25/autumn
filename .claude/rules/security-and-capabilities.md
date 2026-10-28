---
paths: src-tauri/**/*, src/**/*.{ts,tsx}
---

# Security, Capabilities & Data Authority

Webview IPC inputs, MCP tool inputs, and note Markdown (which AI agents can write) are all untrusted.

---

## 1. Custom Commands & Tauri Capabilities (ACL)

- Tauri commands registered in `invoke_handler` are accessible to application windows by default unless declared in `tauri_build::AppManifest::commands`.
- Register mutating commands (note/group writes, deletes, image writes) in `src-tauri/build.rs` and scope their permissions in `src-tauri/capabilities/` and `src-tauri/permissions/`, granted only to the `main` window.
- `std::fs` does NOT inherit `tauri-plugin-fs` scopes. Any Rust filesystem access (database file, image storage if it is a folder) must enforce its own policy.

---

## 2. Persistence & Data Privacy

- Only the Rust repository adapter touches SQLite. Components never issue SQL; if `tauri-plugin-sql` is ever chosen (TBD), its webview permissions must stay locked down.
- Always use parameterized queries; never interpolate input into SQL.
- Never expose the database path, SQL, or raw storage errors in DTOs or MCP results.
- Never log full note content; log IDs and `requestId`. No secrets are expected in this app; if any are introduced, they stay in Rust and out of DTOs, `VITE_*` variables, and logs.

---

## 3. MCP Boundary

- MCP tools map 1:1 onto existing Rust use cases and inherit their four-tier validation. No raw-SQL, generic mutate, or filesystem-path tools.
- MCP gets no capability the UI commands do not have.
- Topology (sidecar vs separate process) and multi-process locking are **TBD — pending decision**; whichever is chosen, it must not bypass the service layer.

---

## 4. Markdown Rendering, Images & CSP

- Sanitize HTML produced from note Markdown; never execute embedded scripts or event handlers.
- Replace the scaffold's `"csp": null` in `src-tauri/tauri.conf.json` with an explicit CSP before rendering notes.
- Images load only from app-managed storage (storage TBD). Image references from Markdown never resolve to arbitrary filesystem paths; if storage is a folder, canonicalize and reject `..` traversal and symlink escapes.
- Remote images are **TBD — pending decision**; keep them blocked by the CSP until decided.
