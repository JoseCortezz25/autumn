# Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

## Scope

This policy governs Windows Authenticode code signing for official releases of
**Autumn** (`https://github.com/JoseCortezz25/autumn`).

Only release binaries built from protected `main` commits and version tags
(`v*.*.*`) via GitHub Actions in `JoseCortezz25/autumn` are submitted for
signing:

- `autumn.exe` — Autumn desktop application binary
- `autumn-mcp.exe` — bundled local MCP stdio server sidecar
- `Autumn_<version>_x64-setup.exe` — Windows NSIS installer

No third-party or closed-source binaries authored outside this repository are
signed under this policy.

## Team Roles and Security

- **Committers and Reviewers**: Alfonso José Chavarro Cortes (`@JoseCortezz25`)
- **Approvers**: Alfonso José Chavarro Cortes (`@JoseCortezz25`)

All maintainers and approvers enforce multi-factor authentication (MFA) on
GitHub and SignPath accounts. Changes to `main` are verified through automated
formatting, linting, type checking, and unit test checks before release.

## Privacy Policy

Autumn is a local-first desktop notes application. This program will not
transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it.

- All user notes, groups, images, databases, meeting recordings, and
  transcriptions are stored locally on the user's device in SQLite.
- Autumn does not collect analytics, crash telemetry, or usage metrics.
- Network requests occur only when:
  - Checking for or downloading signed application updates from GitHub Releases
    (`https://github.com/JoseCortezz25/autumn/releases/latest/download/latest.json`).
  - Fetching link metadata (page title and favicon) for URLs the user places in
    a note.
  - Downloading an open-source Whisper transcription model when the user
    explicitly starts local meeting transcription.
