/** Wire contracts mirroring `McpSetupDto` in `src-tauri/src/features/mcp/dto.rs`. */

export const HOST_PLATFORMS = {
  macos: 'macos',
  windows: 'windows',
  linux: 'linux',
  other: 'other'
} as const;

export type HostPlatform = (typeof HOST_PLATFORMS)[keyof typeof HOST_PLATFORMS];

export interface McpToolInputDto {
  name: string;
  /** JSON Schema type label (`string`, `integer`, `string | null`). */
  type: string;
  isRequired: boolean;
  description: string;
}

export interface McpToolDto {
  name: string;
  title: string;
  description: string;
  isReadOnly: boolean;
  isDestructive: boolean;
  isIdempotent: boolean;
  inputs: McpToolInputDto[];
}

export interface McpManifestDto {
  /** Server name agents register (`notacion`). */
  name: string;
  version: string;
  tools: McpToolDto[];
}

export interface McpBinaryDto {
  /** Absolute path of the sidecar for this install (expected path if missing). */
  path: string;
  isFound: boolean;
  isExecutable: boolean;
}

export interface McpSetupDto {
  binary: McpBinaryDto;
  databasePath: string;
  /** `macos` | `windows` | `linux` | `other` (unknown values read as `other`). */
  platform: string;
  manifest: McpManifestDto;
}
