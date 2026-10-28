//! Use case behind the AI / MCP setup screen. Pure apart from the injected
//! filesystem probe, so it is tested without touching the real install.

use super::manifest::{ServerManifest, embedded_manifest};
use super::sidecar::{BinaryProbe, ResolvedBinary, select_binary, sidecar_candidates};
use crate::ipc::error::AppError;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    MacOs,
    Windows,
    Linux,
    Other,
}

impl Platform {
    pub fn current() -> Self {
        Self::from_os(std::env::consts::OS)
    }

    pub fn from_os(os: &str) -> Self {
        match os {
            "macos" => Self::MacOs,
            "windows" => Self::Windows,
            "linux" => Self::Linux,
            _ => Self::Other,
        }
    }

    pub fn is_windows(self) -> bool {
        self == Self::Windows
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::MacOs => "macos",
            Self::Windows => "windows",
            Self::Linux => "linux",
            Self::Other => "other",
        }
    }
}

/// Facts about this install gathered by the command (no I/O happens here).
#[derive(Debug, Clone)]
pub struct SetupEnvironment {
    pub executable_dir: Option<PathBuf>,
    pub dev_binaries_dir: Option<PathBuf>,
    pub target_triple: String,
    pub database_path: PathBuf,
    pub platform: Platform,
}

#[derive(Debug, Clone)]
pub struct McpSetup {
    pub binary: ResolvedBinary,
    pub database_path: PathBuf,
    pub platform: Platform,
    pub manifest: ServerManifest,
}

pub fn get_mcp_setup(
    environment: &SetupEnvironment,
    probe: impl Fn(&Path) -> BinaryProbe,
) -> Result<McpSetup, AppError> {
    let candidates = sidecar_candidates(
        environment.executable_dir.as_deref(),
        environment.dev_binaries_dir.as_deref(),
        &environment.target_triple,
        environment.platform.is_windows(),
    );
    let binary = select_binary(&candidates, probe)
        .ok_or_else(|| AppError::internal("The MCP server location could not be determined."))?;
    Ok(McpSetup {
        binary,
        database_path: environment.database_path.clone(),
        platform: environment.platform,
        manifest: embedded_manifest()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn environment(executable_dir: Option<&str>) -> SetupEnvironment {
        SetupEnvironment {
            executable_dir: executable_dir.map(PathBuf::from),
            dev_binaries_dir: None,
            target_triple: "aarch64-apple-darwin".to_owned(),
            database_path: PathBuf::from("/data/notacion.db"),
            platform: Platform::MacOs,
        }
    }

    #[test]
    fn maps_known_operating_systems() {
        assert_eq!(Platform::from_os("macos").as_str(), "macos");
        assert_eq!(Platform::from_os("windows"), Platform::Windows);
        assert_eq!(Platform::from_os("linux").as_str(), "linux");
        assert_eq!(Platform::from_os("freebsd"), Platform::Other);
    }

    #[test]
    fn reports_the_sidecar_next_to_the_executable_with_the_manifest() {
        let setup = get_mcp_setup(&environment(Some("/app/MacOS")), |_| BinaryProbe {
            exists: true,
            is_executable: true,
        })
        .expect("setup");
        assert_eq!(setup.binary.path, PathBuf::from("/app/MacOS/notacion-mcp"));
        assert!(setup.binary.probe.is_executable);
        assert_eq!(setup.database_path, PathBuf::from("/data/notacion.db"));
        assert!(!setup.manifest.tools.is_empty());
    }

    #[test]
    fn fails_cleanly_when_the_executable_location_is_unknown() {
        let error = get_mcp_setup(&environment(None), |_| BinaryProbe::default())
            .expect_err("no candidates");
        assert_eq!(error.code, crate::ipc::error::ErrorCode::InternalError);
    }
}
