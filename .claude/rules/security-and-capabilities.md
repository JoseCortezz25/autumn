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

- Only the Rust repository adapter touches SQLite. Components never issue SQL; `tauri-plugin-sql` is not used.
- Always use parameterized queries; never interpolate input into SQL.
- Never expose the database path, SQL, or raw storage errors in DTOs or MCP results.
- Never log full note content; log IDs and `requestId`. No secrets are expected in this app; if any are introduced, they stay in Rust and out of DTOs, `VITE_*` variables, and logs.

---

## 3. MCP Boundary

- MCP tools map 1:1 onto the same intent-level operations as the UI commands and enforce the same four-tier validation (shared contract). No raw-SQL, generic mutate, or filesystem-path tools.
- MCP gets no capability the UI commands do not have.
- The MCP server is a separate process sharing the SQLite file; it must enforce `docs/contracts/notes-contract.md` and refuse to run on a `PRAGMA user_version` mismatch.

---

## 4. Markdown Rendering, Images & CSP

- Sanitize HTML produced from note Markdown; never execute embedded scripts or event handlers.
- Keep the explicit CSP in `src-tauri/tauri.conf.json` (never `"csp": null`); raw HTML in Markdown is never rendered.
- `script-src` allows `'wasm-unsafe-eval'` only because the lazy PDF renderer (`@react-pdf/renderer`) lays out pages with yoga, which is WebAssembly. It allows compiling WebAssembly, not JS `eval`. Never add `'unsafe-eval'`.
- Images load only from SQLite BLOBs via `notacion-image://<uuid>`; ids are validated as UUIDs, so references never resolve to filesystem paths. Only PNG/JPEG/GIF/WebP (no SVG), ≤ 10 MB, signature-checked.
- Remote images stay blocked by the CSP.
