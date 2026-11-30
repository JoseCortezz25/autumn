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
- Remote images stay blocked by the CSP. Never add a remote origin to `img-src`.

---

## 5. Network Fetches (Link Previews)

Rendering a note fetches the title and favicon of its bare URLs (`get_link_preview`, `src-tauri/src/features/link_previews/`). Note Markdown is untrusted, so a note must never become a way to probe the local network:

- **URL policy** (`url_policy.rs`): `http`/`https` only, no user name or password, at most 2048 bytes; hosts parsed with WHATWG rules (decimal, octal and hex IPv4 forms become dotted addresses). Refused: `localhost`, single-label names and local suffixes (`.local`, `.internal`, `.lan`, `.home.arpa`...), and any literal address that is not public.
- **Address policy** (`is_blocked_ip`): loopback, private, link-local, CGNAT, multicast, unspecified, documentation, benchmarking and reserved IPv4; IPv6 outside global unicast (ULA, link-local, multicast, `::1`, `::`), Teredo and documentation; IPv4-mapped, IPv4-compatible, NAT64 and 6to4 forms judged by their IPv4 address. The HTTP adapter's resolver refuses a host when **any** resolved address is blocked and the connection only uses the addresses it returned (no DNS rebinding window); no proxy (it would resolve names itself).
- **Redirects**: followed by the service, at most 3, each target checked by the same URL policy before it is requested (and its addresses by the resolver).
- **Request limits**: ~5 s resolve/connect/read timeouts (12 s per request), no cookies (the crate's cookie feature is off), no credentials, a generic User-Agent with no user or machine data, at most 256 KB of HTML and 64 KB per favicon; blocking I/O runs on the blocking pool.
- **Content**: titles are decoded and cleaned text only (never HTML); favicons are accepted only as PNG/ICO/JPEG/GIF/WebP by signature (never SVG).
- **Cache path policy** (`adapters/disk_cache.rs`): files live in the app's cache directory (`link-previews/entries/<sha256>.json`, `link-previews/favicons/<sha256>`); every file name is a SHA-256 hex computed by Rust, never text from a note, a page or the webview; symlinks and oversized files are never read; writes are atomic (temporary file + rename).
- **`notacion-favicon://<sha256-hex>`** (`protocol.rs`): main window only; the path is validated as 64 lowercase hex characters; the bytes are re-checked (hash and signature) and served with their sniffed type, `nosniff` and `default-src 'none'`. It is the only scheme added to `img-src` (both CSP configs) for this feature.
- The command is granted to the `main` window only (`build.rs` + `capabilities/default.json`); there is no MCP tool.
