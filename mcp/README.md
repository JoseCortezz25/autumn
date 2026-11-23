# notacion MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI
agents (Claude Code, Claude Desktop, opencode, ...) read and edit your notacion
notes. It is a separate stdio process (TypeScript, compiled with
`bun build --compile`) that opens the **same SQLite file** as the desktop app and
enforces the same rules (`docs/contracts/notes-contract.md`). The app notices
its writes within about a second and refreshes.

- It never creates or migrates the database: open the notacion app once first.
- At startup it checks `PRAGMA user_version` and refuses to run on a mismatch
  (update the server to the version bundled with your app).
- It logs to stderr only (tool names and error codes, never note content).

## Tools

| Tool                 | Kind        | What it does                                                                                     |
| -------------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `list_groups`        | read        | Groups in sidebar order.                                                                         |
| `list_notes`         | read        | Note summaries (no content), newest first; optional `groupId` or `ungrouped` filter.             |
| `get_note`           | read        | Full Markdown content plus `version`.                                                            |
| `search_notes`       | read        | Title/content substring search (same semantics as the app); returns snippets, not content.       |
| `create_note`        | write       | New note; `title` defaults to `Untitled`; optional `groupId`.                                    |
| `update_note`        | write       | Replace title and/or content. Requires `expectedVersion`; a stale version fails with `conflict`. |
| `append_to_note`     | write       | Append text on a new line, read and write in one transaction.                                    |
| `move_note_to_group` | write       | Move to a group or to Ungrouped (`groupId: null`). Does not change `version`.                    |
| `pin_note`           | write       | Pin to the app sidebar (idempotent; keeps the first `pinnedAt`). Does not change `version`.      |
| `unpin_note`         | write       | Remove the pin (idempotent). Does not change `version`.                                          |
| `create_group`       | write       | New group at the end of the sidebar.                                                             |
| `rename_group`       | write       | Rename a group (names are unique ignoring case).                                                 |
| `get_backlinks`      | read        | Notes that reference a note through `[[its title]]`, with a snippet around the link.             |
| `get_note_graph`     | read        | Link graph (notes, ghost nodes for missing titles, edges); optional `noteId` + `depth`.          |
| `delete_note`        | destructive | Permanently delete a note.                                                                       |
| `delete_group`       | destructive | Permanently delete a group; its notes become Ungrouped.                                          |

Note content can reference other notes with `[[Note title]]` or
`[[Note title|shown text]]` (`docs/contracts/notes-contract.md` §9). Writes keep
the link index up to date exactly like the app, and renaming a note through
`update_note` rewrites links to it in other notes (bumping their `version`).

Images cannot be uploaded through MCP. Note content may contain
`![alt](notacion-image://<id>)` references to images stored in the app; agents
should keep them intact.

Failed calls return `isError: true` with
`{ "error": { "code", "message", "retryable" } }`, where `code` is one of the
app's error codes: `validation_failed`, `not_found`, `conflict`,
`storage_error`, `internal_error`. Malformed arguments (wrong JSON types) are
rejected by the MCP SDK before reaching the server.

## Build

```bash
pnpm mcp:build   # -> src-tauri/binaries/notacion-mcp-<target-triple>
```

The Tauri build runs this automatically (`beforeBuildCommand`) and ships the
binary as a sidecar (`bundle.externalBin`). The app itself never spawns it;
MCP clients do.

The build also writes `src-tauri/src/features/mcp/mcp-manifest.json`, which the
app embeds for **Settings → AI / MCP** (binary path, tool list and per-agent
setup snippets). It is generated from the same tool declarations the server
registers (`src/tools/tool-definition.ts`); `notacion-mcp --manifest` prints
the same JSON without opening the database. `bun test` fails if the committed
file drifts from the tools, so run `pnpm mcp:build` after changing a tool.

## Register it

The easiest way is **Settings → AI / MCP** in the app: it shows the exact
binary path for your install and ready-to-copy snippets for Claude Code,
Claude Desktop, Cursor, VS Code, opencode and Codex CLI. Manually, use the
built binary path (or the sidecar installed next to the app, e.g.
`/Applications/notacion.app/Contents/MacOS/notacion-mcp` on macOS).

**Claude Code**

```bash
claude mcp add notacion -- /path/to/notacion-mcp-aarch64-apple-darwin
```

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "notacion": {
      "command": "/path/to/notacion-mcp-aarch64-apple-darwin"
    }
  }
}
```

**opencode** (`opencode.json`)

```json
{
  "mcp": {
    "notacion": {
      "type": "local",
      "command": ["/path/to/notacion-mcp-aarch64-apple-darwin"],
      "enabled": true
    }
  }
}
```

### Database location

By default the server uses the app's database:

| OS      | Path                                                                                |
| ------- | ----------------------------------------------------------------------------------- |
| macOS   | `~/Library/Application Support/com.alfonsochavarro.notacion/notacion.db`            |
| Windows | `%APPDATA%\com.alfonsochavarro.notacion\notacion.db`                                |
| Linux   | `$XDG_DATA_HOME/com.alfonsochavarro.notacion/notacion.db` (or `~/.local/share/...`) |

Set `NOTACION_DB_PATH` to point it elsewhere, e.g.
`claude mcp add notacion -e NOTACION_DB_PATH=/path/to/notacion.db -- /path/to/binary`.

## Safety notes

- `delete_note` and `delete_group` are permanent and annotated
  `destructiveHint: true`; `update_note` overwrites content and is annotated
  destructive too. Keep your client's confirmation prompts on for them.
- `update_note` uses optimistic concurrency, so an agent cannot silently
  overwrite edits you made in the app after it read the note.
- Note content written by agents is untrusted: the app renders Markdown without
  raw HTML and blocks remote images.

## Development

```bash
pnpm mcp:typecheck   # tsc --noEmit
pnpm mcp:test        # bun test (temp DBs built from the Rust migrations)
pnpm mcp:smoke       # build, then drive the binary over stdio with the MCP client
```

Layout: `src/db` (connection, pragmas, version check, path), `src/features/*`
(contract validation, repositories, services), `src/tools` (MCP tool adapters),
`src/index.ts` (entry).
