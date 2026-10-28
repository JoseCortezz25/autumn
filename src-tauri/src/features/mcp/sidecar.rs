//! Locating the MCP sidecar binary for this install.
//!
//! Tauri ships `bundle.externalBin` entries next to the main executable with
//! the `-<target-triple>` suffix removed: `tauri-build` copies them into the
//! cargo target directory for `tauri dev` / `--no-bundle` builds
//! (`copy_binaries`, which does `.replace("-{target_triple}", "")`), and the
//! bundler places them beside the app binary (`Contents/MacOS/` on macOS, the
//! install directory on Windows, `/usr/bin` for Linux packages). This is also
//! where `tauri-plugin-shell` resolves sidecars: `current_exe().parent()`.

use std::path::{Path, PathBuf};

/// `bundle.externalBin` base name (`binaries/notacion-mcp`).
pub const SIDECAR_NAME: &str = "notacion-mcp";

/// File name of the sidecar as installed next to the app (no triple suffix).
pub fn installed_file_name(is_windows: bool) -> String {
    if is_windows {
        format!("{SIDECAR_NAME}.exe")
    } else {
        SIDECAR_NAME.to_owned()
    }
}

/// File name `pnpm mcp:build` writes into `src-tauri/binaries/`.
pub fn build_output_file_name(target_triple: &str, is_windows: bool) -> String {
    let extension = if is_windows { ".exe" } else { "" };
    format!("{SIDECAR_NAME}-{target_triple}{extension}")
}

/// Where to look, most preferred first. `dev_binaries_dir` is the source
/// `src-tauri/binaries` directory and is only passed in debug builds, so a
/// development checkout points agents at the binary `pnpm mcp:build` refreshes.
pub fn sidecar_candidates(
    executable_dir: Option<&Path>,
    dev_binaries_dir: Option<&Path>,
    target_triple: &str,
    is_windows: bool,
) -> Vec<PathBuf> {
    let mut candidates = Vec::with_capacity(2);
    if let Some(directory) = dev_binaries_dir {
        candidates.push(directory.join(build_output_file_name(target_triple, is_windows)));
    }
    if let Some(directory) = executable_dir {
        candidates.push(directory.join(installed_file_name(is_windows)));
    }
    candidates
}

/// What the filesystem says about one candidate path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct BinaryProbe {
    pub exists: bool,
    pub is_executable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedBinary {
    pub path: PathBuf,
    pub probe: BinaryProbe,
}

/// First candidate that exists; when none does, the most preferred one is
/// reported (as missing) so the UI can still show where it is expected.
pub fn select_binary(
    candidates: &[PathBuf],
    probe: impl Fn(&Path) -> BinaryProbe,
) -> Option<ResolvedBinary> {
    let probed: Vec<ResolvedBinary> = candidates
        .iter()
        .map(|path| ResolvedBinary {
            path: path.clone(),
            probe: probe(path),
        })
        .collect();
    let preferred = probed.first().cloned();
    probed
        .into_iter()
        .find(|binary| binary.probe.exists)
        .or(preferred)
}

/// Real filesystem probe: a regular file, executable by someone on Unix.
pub fn probe_file(path: &Path) -> BinaryProbe {
    let Ok(metadata) = std::fs::metadata(path) else {
        return BinaryProbe::default();
    };
    if !metadata.is_file() {
        return BinaryProbe::default();
    }
    BinaryProbe {
        exists: true,
        is_executable: is_executable(&metadata),
    }
}

#[cfg(unix)]
fn is_executable(metadata: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    metadata.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn is_executable(_metadata: &std::fs::Metadata) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    const TRIPLE: &str = "aarch64-apple-darwin";

    #[test]
    fn installed_names_drop_the_triple_like_tauri_does() {
        assert_eq!(installed_file_name(false), "notacion-mcp");
        assert_eq!(installed_file_name(true), "notacion-mcp.exe");
        assert_eq!(
            build_output_file_name("x86_64-pc-windows-msvc", true),
            "notacion-mcp-x86_64-pc-windows-msvc.exe"
        );
    }

    #[test]
    fn bundled_app_looks_only_next_to_the_executable() {
        let exe_dir = Path::new("/Applications/notacion.app/Contents/MacOS");
        let candidates = sidecar_candidates(Some(exe_dir), None, TRIPLE, false);
        assert_eq!(
            candidates,
            vec![PathBuf::from(
                "/Applications/notacion.app/Contents/MacOS/notacion-mcp"
            )]
        );
    }

    #[test]
    fn debug_builds_prefer_the_source_binaries_directory() {
        let candidates = sidecar_candidates(
            Some(Path::new("/repo/src-tauri/target/debug")),
            Some(Path::new("/repo/src-tauri/binaries")),
            TRIPLE,
            false,
        );
        assert_eq!(
            candidates,
            vec![
                PathBuf::from("/repo/src-tauri/binaries/notacion-mcp-aarch64-apple-darwin"),
                PathBuf::from("/repo/src-tauri/target/debug/notacion-mcp"),
            ]
        );
    }

    #[test]
    fn windows_candidates_use_the_exe_extension() {
        let candidates = sidecar_candidates(
            Some(Path::new(r"C:\Program Files\notacion")),
            None,
            "x86_64-pc-windows-msvc",
            true,
        );
        assert_eq!(
            candidates,
            vec![Path::new(r"C:\Program Files\notacion").join("notacion-mcp.exe")]
        );
    }

    #[test]
    fn selects_the_first_existing_candidate() {
        let candidates = vec![PathBuf::from("/a/missing"), PathBuf::from("/b/present")];
        let resolved = select_binary(&candidates, |path| BinaryProbe {
            exists: path.starts_with("/b"),
            is_executable: true,
        })
        .expect("resolved");
        assert_eq!(resolved.path, PathBuf::from("/b/present"));
        assert!(resolved.probe.exists);
    }

    #[test]
    fn reports_the_preferred_candidate_when_nothing_exists() {
        let candidates = vec![PathBuf::from("/a/first"), PathBuf::from("/b/second")];
        let resolved = select_binary(&candidates, |_| BinaryProbe::default()).expect("resolved");
        assert_eq!(resolved.path, PathBuf::from("/a/first"));
        assert!(!resolved.probe.exists);
        assert!(select_binary(&[], |_| BinaryProbe::default()).is_none());
    }

    #[test]
    fn probe_reports_missing_files_and_directories() {
        let missing = std::env::temp_dir().join("notacion-mcp-definitely-missing");
        assert_eq!(probe_file(&missing), BinaryProbe::default());
        assert!(!probe_file(&std::env::temp_dir()).exists);
    }

    #[cfg(unix)]
    #[test]
    fn probe_detects_the_executable_bit() {
        use std::os::unix::fs::PermissionsExt;
        let path =
            std::env::temp_dir().join(format!("notacion-mcp-probe-{}", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"#!/bin/sh\n").expect("write");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).expect("chmod");
        let plain = probe_file(&path);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        let executable = probe_file(&path);
        std::fs::remove_file(&path).expect("cleanup");
        assert!(plain.exists && !plain.is_executable);
        assert!(executable.exists && executable.is_executable);
    }
}
