# Cross-platform testing (Linux and Windows)

Autumn renders in WebKitGTK on Linux and in WebView2 (Chromium) on Windows, and
draws its own window controls on Linux only. The tests cover both from any
machine.

## Commands

| Command                                        | What it runs                                    |
| ---------------------------------------------- | ----------------------------------------------- |
| `pnpm exec playwright install chromium webkit` | Once per machine: the two browser engines       |
| `pnpm run test:e2e`                            | Both E2E projects                               |
| `pnpm run test:e2e:windows`                    | Windows project only (Chromium)                 |
| `pnpm run test:e2e:linux`                      | Linux project only (WebKit)                     |
| `pnpm run test:platforms`                      | Vitest, MCP tests and E2E                       |
| `pnpm exec playwright test --ui`               | E2E with the Playwright UI                      |
| `pnpm exec playwright show-report`             | Report of the last run (traces of failed tests) |

Playwright starts Vite on port **1425**, so it can run next to
`pnpm tauri dev` (port 1420).

## Which layer tests what

| Layer                                | Covers                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `src/app/platform-support.test.tsx`  | Platform detection, shortcut labels, title bar controls per OS                  |
| `src-tauri/src/contract_tests.rs`    | Linux/Windows window config parity, MCP sidecar names per OS                    |
| `tests/e2e/platform-chrome.spec.ts`  | Window controls, splits, closing, shortcuts, layout at both window sizes        |
| `tests/e2e/notes-and-themes.spec.ts` | Note editing, search, sidebar, themes, transparency, High Contrast, wide tables |

## How the E2E projects work

| Project   | Engine   | User agent    | Stands for |
| --------- | -------- | ------------- | ---------- |
| `windows` | Chromium | Windows, Edge | WebView2   |
| `linux`   | WebKit   | X11, Linux    | WebKitGTK  |

The engine decides layout and CSS. The user agent decides the app's platform
branches (`html[data-linux-main-window]`, the Linux window controls). Both run
on any OS, so CI runs all four combinations.

There is no Rust process. `tests/e2e/tauri-mock.ts` defines
`window.__TAURI_INTERNALS__` before the app loads and forwards every IPC call
to `MockBackend`, which lives in the test process:

- **Data survives `page.reload()`**, as SQLite does.
- **Permissions are the real ones.** The mock reads
  `src-tauri/capabilities/default.json` and refuses any command the `main`
  window is not granted.
- **Requests are strict.** Missing or unknown fields are refused, like the Rust
  DTOs (`deny_unknown_fields`).
- **Nothing fails silently.** The `app` fixture fails the test on any refused
  call or uncaught page error.

### What it does not prove

- Playwright's WebKit is close to WebKitGTK, not identical: the version differs,
  and on Windows it is a different port. Check engine bugs in the real app.
- The app's CSP is not applied (Vite serves the page), and native behaviour
  (Mica, real window dragging, installers) is not exercised.
- The mock is not the Rust core. Rust rules are tested with `pnpm rust:test`.

## Adding a test

```ts
import { expect, test } from './fixtures';
import { LINUX_ONLY } from './platforms';
import { WELCOME_NOTE } from './seed-data';

// Runs in both projects.
test('opens a note', async ({ app }) => {
  await app.openNote(WELCOME_NOTE.title);
});

// Runs in one project only.
test('minimizes', { tag: LINUX_ONLY }, async ({ app }) => {
  // ...
  expect(app.tauri.windowCalls()).toContainEqual({
    command: 'minimize',
    args: { label: 'main' }
  });
});
```

- Find controls by role, with names from `messages.ts`.
- Assert what was stored with `app.tauri.backend`, not only what is shown.
- Start with other preferences through
  `test.use({ settings: { theme: { theme: 'dark' } } })`.
- Use the helpers in `layout.ts` for geometry: they wait for the sidebar
  animation.
- A new command needs a handler in `mock-backend.ts`, typed with the DTOs of its
  `*.contracts.ts`. Never change the CSP or the capabilities for a test.

## CI

`.github/workflows/cross-platform-ci.yml` runs on every pull request and on
pushes to `main`, on `ubuntu-latest` and `windows-latest`:

- **`test-matrix`**: Vitest, MCP typecheck, tests and smoke test, `cargo fmt`,
  Clippy and the Rust tests.
- **`e2e-matrix`**: both E2E projects. On failure it uploads
  `playwright-report-<os>`.

Windows jobs check out LF line endings, because some fixtures are compared byte
for byte. On a Windows clone use `git config core.autocrlf false`.

## Windows notes

- An open SQLite file cannot be deleted. In MCP tests always delete through
  `createTempDatabase().cleanup()`.
- `pnpm mcp:build` fails with `EPERM` while an MCP client is running the
  sidecar. Close the client first.
