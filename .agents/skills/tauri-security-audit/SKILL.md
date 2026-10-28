---
name: tauri-security-audit
description: 'Trigger: Tauri security, capabilities, permissions, CSP, Markdown sanitization, SQL injection, MCP exposure, image paths. Audit and enforce Tauri 2 security boundaries.'
license: Apache-2.0
metadata:
  author: 'JoseCortezz25'
  version: '1.0'
---

## Activation Contract

Load this skill when:

- Modifying `src-tauri/capabilities/`, `src-tauri/permissions/`, `src-tauri/tauri.conf.json`, or `src-tauri/build.rs`.
- Implementing SQLite access, image storage, Markdown rendering, or MCP tools.
- Auditing security boundaries between the webview, the Rust local core, and MCP clients.

## Hard Rules

- Treat webview IPC inputs, MCP tool inputs, and note Markdown as untrusted data.
- Never build SQL from input; use parameterized queries. Components never issue SQL.
- Sanitize rendered Markdown HTML and keep an explicit CSP (replace the scaffold's `"csp": null`). Remote images stay blocked until decided (TBD).
- Image references resolve only inside app-managed storage; if storage is a folder, reject `..`, absolute paths, and symlink escapes.
- MCP tools map 1:1 to existing use cases; no raw-SQL, generic mutate, or filesystem tools.
- Declare mutating custom commands in `tauri_build::AppManifest::commands` and scope them in `capabilities/` to the `main` window.
- Never log full note content or expose the database path, SQL, or raw storage errors in DTOs.

## Decision Gates

| Resource / Action             | Security Mechanism                       | Required Verification                                         |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| Note/group read or write      | Rust service + repository adapter        | Parameterized SQL, four-tier validation, transactional writes |
| Rendered Markdown             | Sanitizer + CSP                          | No script execution, no unapproved remote loads               |
| Image reference               | App-managed image store                  | No arbitrary paths; traversal and symlink escapes rejected    |
| Custom mutating Tauri command | `build.rs` `AppManifest::commands` + ACL | Permission granted only to intended window (`main`)           |
| MCP tool                      | Service-layer reuse                      | Same validation as the UI command; no extra capabilities      |

## Execution Steps

1. Identify every trust boundary crossed (Webview → Rust IPC, MCP client → Rust, Rust → SQLite/filesystem, Markdown → webview).
2. Verify mutating commands are registered in `build.rs` and scoped in `capabilities/default.json`.
3. Audit SQL construction, Markdown sanitization, CSP, and image path handling.
4. Confirm note content and storage details are excluded from DTOs and logs.
5. Add negative tests proving invalid input, unknown IDs, and out-of-storage image references fail with `validation_failed`, `not_found`, or `permission_denied`.

## Output Contract

Return:

- Security checklist results (`ACL`, `SQL`, `Markdown/CSP`, `Image Storage`, `MCP Exposure`, `Logging`).
- Files modified to enforce the policy in Rust.
- Negative test cases proving unauthorized operations are rejected.

## References

- `../../../.claude/rules/security-and-capabilities.md` — Normative security rules.
