# Autumn MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI
agents (Claude Code, Claude Desktop, opencode, ...) read and edit your Autumn
notes. It is a separate stdio process (TypeScript, compiled with
`bun build --compile`) that opens the **same SQLite file** as the desktop app and
enforces the same rules (`docs/contracts/notes-contract.md`). The app notices
its writes within about a second and refreshes.

- It never creates or migrates the database: open the Autumn app once first.
- At startup it checks `PRAGMA user_version` and refuses to run on a mismatch
  (update the server to the version bundled with your app).
- It logs to stderr only (tool names and error codes, never note content).

## Tools

### Notes & Hierarchy

| Tool                  | Kind        | What it does                                                                                                                     |
| --------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `list_notes`          | read        | Note summaries with composable filters (`groupId`, `ungrouped`, `parentId`, `recursive`, `databaseId`, `kind`, `pinnedOnly`), sort & pagination. |
| `get_note`            | read        | Full Markdown content plus `version`; optional `includeRelations: true` returns `ancestors`, `children`, hosted `databases`, and `meetings`. |
| `get_note_tree`       | read        | Workspace or subtree hierarchy (groups, root notes, nested child pages, hosted databases with `rowCount`, and meetings) without bodies. |
| `search_notes`        | read        | Unicode/diacritic-insensitive search across title, content, and row properties with title-first ranking, `matchMode`, `scope`, and filters. |
| `create_note`         | write       | New note (`title` defaults to `Untitled`); optional `groupId` and `parentId` (syncs `<!-- page: <id> -->` in parent).            |
| `update_note`         | write       | Replace title and/or content. Requires `expectedVersion`; a stale version fails with `conflict`.                                 |
| `patch_note`          | write       | Targeted exact substring replacement (`oldText` → `newText`) guarded by `expectedVersion`; preserves embedded blocks safely.     |
| `append_to_note`      | write       | Append text on a new line, read and write in one transaction.                                                                    |
| `move_note_to_group`  | write       | Move to a group or to Ungrouped (`groupId: null`). Does not change `version`.                                                    |
| `move_note_to_parent` | write       | Reparent an ordinary page (syncs `<!-- page: <id> -->` markers). Requires `expectedVersion`.                                     |
| `pin_note`            | write       | Pin to the app sidebar (idempotent; keeps the first `pinnedAt`). Does not change `version`.                                      |
| `unpin_note`          | write       | Remove the pin (idempotent). Does not change `version`.                                                                          |
| `get_backlinks`       | read        | Notes that reference a note through `[[its title]]`, with a snippet around the link.                                             |
| `get_note_graph`      | read        | Link graph (notes, ghost nodes, edges); optional `noteId`, `depth`, and `includeHierarchy: true` (adds parent & database edges). |
| `delete_note`         | destructive | Permanently delete a note, its child pages, and hosted meetings (refused if a meeting is recording).                             |

### Groups

| Tool           | Kind        | What it does                                                          |
| -------------- | ----------- | --------------------------------------------------------------------- |
| `list_groups`  | read        | Groups in sidebar order.                                              |
| `create_group` | write       | New group at the end of the sidebar.                                  |
| `rename_group` | write       | Rename a group (names are unique ignoring case).                      |
| `delete_group` | destructive | Permanently delete a group; its notes become Ungrouped.               |

### Databases

| Tool                             | Kind        | What it does                                                                                                              |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `create_database`                | write       | Create a database hosted by a note (embeds `` ```autumn-database `` fence by default); supports `optionColors` on select. |
| `list_databases`                 | read        | List databases with `rowCount`, filterable by `hostNoteId` and `query`, with pagination.                                  |
| `get_database`                   | read        | Read database schema, `schemaVersion`, `view`, and `viewVersion`.                                                         |
| `list_database_rows`             | read        | List rows with `includeContent: false`, property `filters`, `query`, `applyViewSort`, and pagination.                     |
| `create_database_row`            | write       | Add a row with optional `title`, `content`, `properties` (by column id or name), and `anchorNoteId` / `placement`.        |
| `update_row_properties`          | write       | Patch row properties (by column id or unambiguous name) guarded by `expectedVersion`.                                     |
| `move_row_to_database`           | write       | Move a row into another database guarded by `expectedVersion`.                                                            |
| `unlink_row`                     | write       | Convert a row into an ordinary child page under the same host.                                                            |
| `reorder_database_row`           | write       | Place a row before or after another row in manual order.                                                                  |
| `update_database_view`           | write       | Update `hiddenColumnIds` and/or `sort` guarded by `expectedViewVersion`.                                                  |
| `delete_database`                | destructive | Permanently delete a database and remove its `autumn-database` fence; rows remain as ordinary pages.                      |
| `add_database_column`            | write       | Add a column (with optional `position` and `optionColors`) guarded by `expectedSchemaVersion`.                            |
| `rename_database_column`         | write       | Rename a column guarded by `expectedSchemaVersion`.                                                                       |
| `change_database_column_type`    | write       | Change a column type (with optional `options` and `optionColors`) guarded by `expectedSchemaVersion`.                     |
| `update_database_column_options` | write       | Replace select column options and colors guarded by `expectedSchemaVersion`.                                              |
| `rename_database_select_option`  | write       | Rename one select option and migrate matching row values atomically.                                                      |
| `delete_database_column`         | destructive | Remove a column from the schema (stored row values stay untouched).                                                       |
| `reorder_database_columns`       | write       | Set column order guarded by `expectedSchemaVersion`.                                                                      |
| `rename_database`                | write       | Rename the database guarded by `expectedSchemaVersion`.                                                                   |

### Meetings & Images (Read-Only)

| Tool            | Kind | What it does                                                                                                       |
| --------------- | ---- | ------------------------------------------------------------------------------------------------------------------ |
| `list_meetings` | read | List and search meetings by `noteId`, `status`, `kind`, and `query` (across title, notes, and transcript segments). |
| `get_meeting`   | read | Read one meeting's metadata, own Markdown `notes`, and ordered transcript `segments`.                              |
| `list_images`   | read | List metadata of app-managed images (optional `noteId` filter and pagination).                                     |
| `get_image`     | read | Read one app-managed image as metadata plus an MCP image content block.                                            |

Note content can reference other notes with `[[Note title]]` or
`[[Note title|shown text]]` (`docs/contracts/notes-contract.md` §9). Writes keep
the link index up to date exactly like the app, and renaming a note through
`update_note` rewrites links to it in other notes (bumping their `version`).

Images cannot be uploaded through MCP. Note content may contain
`![alt](autumn-image://<id>)` references to images stored in the app; agents
should keep them intact.

Failed calls return `isError: true` with
`{ "error": { "code", "message", "retryable" } }`, where `code` is one of the
app's error codes: `validation_failed`, `not_found`, `conflict`,
`storage_error`, `internal_error`. Malformed arguments (wrong JSON types) are
rejected by the MCP SDK before reaching the server.

## Build

```bash
pnpm mcp:build   # -> src-tauri/binaries/autumn-mcp-<target-triple>
```

The Tauri build runs this automatically (`beforeBuildCommand`) and ships the
binary as a sidecar (`bundle.externalBin`). The app itself never spawns it;
MCP clients do.

The build also writes `src-tauri/src/features/mcp/mcp-manifest.json`, which the
app embeds for **Settings → AI / MCP** (binary path, tool list and per-agent
setup snippets). It is generated from the same tool declarations the server
registers (`src/tools/tool-definition.ts`); `autumn-mcp --manifest` prints
the same JSON without opening the database. `bun test` fails if the committed
file drifts from the tools, so run `pnpm mcp:build` after changing a tool.

## Register it

The easiest way is **Settings → AI / MCP** in the app: it shows the exact
binary path for your install and ready-to-copy snippets for Claude Code,
Claude Desktop, Cursor, VS Code, opencode and Codex CLI. Manually, use the
built binary path (or the sidecar installed next to the app, e.g.
`/Applications/Autumn.app/Contents/MacOS/autumn-mcp` on macOS).

**Claude Code**

```bash
claude mcp add autumn -- /path/to/autumn-mcp-aarch64-apple-darwin
```

**Claude Desktop** (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "autumn": {
      "command": "/path/to/autumn-mcp-aarch64-apple-darwin"
    }
  }
}
```

**opencode** (`opencode.json`)

```json
{
  "mcp": {
    "autumn": {
      "type": "local",
      "command": ["/path/to/autumn-mcp-aarch64-apple-darwin"],
      "enabled": true
    }
  }
}
```

### Database location

By default the server uses the app's database:

| OS      | Path                                                                              |
| ------- | --------------------------------------------------------------------------------- |
| macOS   | `~/Library/Application Support/com.alfonsochavarro.notacion/autumn.db`            |
| Windows | `%APPDATA%\com.alfonsochavarro.notacion\autumn.db`                                |
| Linux   | `$XDG_DATA_HOME/com.alfonsochavarro.notacion/autumn.db` (or `~/.local/share/...`) |

Set `AUTUMN_DB_PATH` to point it elsewhere, e.g.
`claude mcp add autumn -e AUTUMN_DB_PATH=/path/to/autumn.db -- /path/to/binary`.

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
