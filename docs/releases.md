# Releases and Auto-Updates

Autumn distributes desktop installers through **GitHub Releases** and checks for
signed updates using `tauri-plugin-updater`.

## One-Time Setup: Updater Signing Key

Tauri requires every remote update package to be cryptographically signed before
the desktop app will install it.

1. Generate a Minisign keypair locally (never commit the private key):

   ```bash
   pnpm tauri signer generate -w ~/.tauri/autumn.key
   ```

2. Copy the contents of `~/.tauri/autumn.key.pub` into `src-tauri/tauri.conf.json`
   under `plugins.updater.pubkey`:

   ```json
   "plugins": {
     "updater": {
       "pubkey": "<contents of autumn.key.pub>",
       "endpoints": [
         "https://github.com/JoseCortezz25/autumn/releases/latest/download/latest.json"
       ]
     }
   }
   ```

   Commit and merge this public key change into `main`. Until `pubkey` is populated,
   the app reports automatic updates as not configured instead of failing.

3. Add the private key to GitHub Actions secrets in
   `JoseCortezz25/autumn` (**Settings → Secrets and variables → Actions**):

   - `TAURI_SIGNING_PRIVATE_KEY`: full contents of `~/.tauri/autumn.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password you chose when generating
     the key (leave empty or omit if you used no password)

## Cutting a Release

1. Prepare the version bump and `CHANGELOG.md` on a branch:

   ```bash
   git fetch origin --tags
   pnpm release v0.5.0 --dry-run
   pnpm release v0.5.0
   pnpm release:check
   ```

2. Open a PR, verify CI passes, and merge it into `main`.

3. Tag the merged commit on `main` and push the tag:

   ```bash
   git checkout main && git pull --ff-only origin main
   git tag v0.5.0
   git push origin v0.5.0
   ```

4. `.github/workflows/release.yml` builds installers for:
   - **macOS** (Apple Silicon `aarch64-apple-darwin` and Intel `x86_64-apple-darwin`)
   - **Windows** (`x86_64-pc-windows-msvc`, NSIS and MSI)
   - **Linux** (`ubuntu-22.04`, `.deb` and `.AppImage`)

   All installers, updater `.sig` files (enabled via
   `src-tauri/tauri.release.conf.json` so local and PR builds stay unsigned
   without requiring the private key), and the merged `latest.json` manifest are
   uploaded to a **draft** GitHub Release (`Autumn v0.5.0`).

5. Review the draft release notes and assets on GitHub, then click **Publish release**.

## How Installed Apps Receive Updates

- On startup (and when the user clicks **Settings → General → Check for updates**,
  runs **Check for updates** in the Command Palette, or uses **Autumn → Check for
  Updates…** on macOS), the Rust core queries
  `https://github.com/JoseCortezz25/autumn/releases/latest/download/latest.json`.
- If a newer version exists, Autumn shows a non-intrusive toast and enables
  **Install and restart** in Settings.
- When installed, Rust downloads the platform bundle, verifies its signature against
  the bundled `pubkey`, finalizes any active meeting recording, applies the update,
  and restarts the app. User SQLite data and images remain untouched.
- **Linux note**: Tauri's in-app updater applies updates to `.AppImage` builds.
  `.deb` and `.rpm` installations must be upgraded manually (or via a package
  manager).
