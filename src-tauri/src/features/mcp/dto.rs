//! IPC contract of `get_mcp_setup` (mirrored in `src/features/mcp/api/mcp.contracts.ts`).

use super::manifest::{ServerManifest, ToolInputManifest, ToolManifest};
use super::service::McpSetup;
use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpSetupDto {
    pub binary: McpBinaryDto,
    /// Shown so the user can see (and override with `AUTUMN_DB_PATH`) the
    /// file agents edit. Main-window only, never sent to the MCP process.
    pub database_path: String,
    /// `macos` | `windows` | `linux` | `other`.
    pub platform: String,
    pub manifest: McpManifestDto,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpBinaryDto {
    pub path: String,
    pub is_found: bool,
    pub is_executable: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpManifestDto {
    pub name: String,
    pub version: String,
    pub tools: Vec<McpToolDto>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpToolDto {
    pub name: String,
    pub title: String,
    pub description: String,
    pub is_read_only: bool,
    pub is_destructive: bool,
    pub is_idempotent: bool,
    pub inputs: Vec<McpToolInputDto>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInputDto {
    pub name: String,
    #[serde(rename = "type")]
    pub value_type: String,
    pub is_required: bool,
    pub description: String,
}

impl From<ToolInputManifest> for McpToolInputDto {
    fn from(input: ToolInputManifest) -> Self {
        Self {
            name: input.name,
            value_type: input.value_type,
            is_required: input.required,
            description: input.description,
        }
    }
}

impl From<ToolManifest> for McpToolDto {
    fn from(tool: ToolManifest) -> Self {
        Self {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            is_read_only: tool.read_only,
            is_destructive: tool.destructive,
            is_idempotent: tool.idempotent,
            inputs: tool.inputs.into_iter().map(McpToolInputDto::from).collect(),
        }
    }
}

impl From<ServerManifest> for McpManifestDto {
    fn from(manifest: ServerManifest) -> Self {
        Self {
            name: manifest.name,
            version: manifest.version,
            tools: manifest.tools.into_iter().map(McpToolDto::from).collect(),
        }
    }
}

impl From<McpSetup> for McpSetupDto {
    fn from(setup: McpSetup) -> Self {
        Self {
            binary: McpBinaryDto {
                path: setup.binary.path.to_string_lossy().into_owned(),
                is_found: setup.binary.probe.exists,
                is_executable: setup.binary.probe.is_executable,
            },
            database_path: setup.database_path.to_string_lossy().into_owned(),
            platform: setup.platform.as_str().to_owned(),
            manifest: McpManifestDto::from(setup.manifest),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::mcp::service::Platform;
    use crate::features::mcp::service::{SetupEnvironment, get_mcp_setup};
    use crate::features::mcp::sidecar::BinaryProbe;
    use std::path::PathBuf;

    #[test]
    fn serializes_the_setup_in_camel_case() {
        let environment = SetupEnvironment {
            executable_dir: Some(PathBuf::from("/app")),
            dev_binaries_dir: None,
            target_triple: "x86_64-unknown-linux-gnu".to_owned(),
            database_path: PathBuf::from("/data/autumn.db"),
            platform: Platform::Linux,
        };
        let setup = get_mcp_setup(&environment, |_| BinaryProbe::default()).expect("setup");
        let value = serde_json::to_value(McpSetupDto::from(setup)).expect("serialize");
        // `join` uses the separator of the OS that runs the test.
        assert_eq!(
            value["binary"]["path"],
            PathBuf::from("/app")
                .join("autumn-mcp")
                .to_string_lossy()
                .as_ref()
        );
        assert_eq!(value["binary"]["isFound"], false);
        assert_eq!(value["binary"]["isExecutable"], false);
        assert_eq!(value["databasePath"], "/data/autumn.db");
        assert_eq!(value["platform"], "linux");
        assert!(value["manifest"].get("schemaVersion").is_none());
        let tool = &value["manifest"]["tools"][0];
        assert!(tool["isReadOnly"].is_boolean());
        assert!(tool["isDestructive"].is_boolean());
        let input = &tool["inputs"][0];
        assert!(input["type"].is_string());
        assert!(input["isRequired"].is_boolean());
        assert!(input.get("value_type").is_none());
    }
}
