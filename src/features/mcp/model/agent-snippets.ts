import { HOST_PLATFORMS } from '../api/mcp.contracts';
import type { HostPlatform } from '../api/mcp.contracts';
import { toShellArgument, toTomlKey, toTomlString } from './config-quoting';

/** Coding agents the setup screen has instructions for, in display order. */
export const AGENT_CLIENTS = [
  'claudeCode',
  'claudeDesktop',
  'cursor',
  'vscode',
  'opencode',
  'codex'
] as const;

export type AgentClient = (typeof AGENT_CLIENTS)[number];

export const SNIPPET_LANGUAGES = {
  shell: 'shell',
  json: 'json',
  toml: 'toml'
} as const;

export type SnippetLanguage =
  (typeof SNIPPET_LANGUAGES)[keyof typeof SNIPPET_LANGUAGES];

export interface AgentSnippet {
  language: SnippetLanguage;
  code: string;
}

export interface SnippetInput {
  /** Name the server is registered under (`notacion`). */
  serverName: string;
  /** Absolute path of the MCP binary. */
  binaryPath: string;
  platform: HostPlatform;
}

export function toHostPlatform(value: string): HostPlatform {
  return (Object.values(HOST_PLATFORMS) as string[]).includes(value)
    ? (value as HostPlatform)
    : HOST_PLATFORMS.other;
}

/** `JSON.stringify` with two-space indentation (what the editors use). */
function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** Words every shell passes through unchanged. */
const SAFE_SHELL_WORD = /^[A-Za-z0-9_-]+$/;

function claudeCodeCommand({
  serverName,
  binaryPath,
  platform
}: SnippetInput): string {
  const isWindows = platform === HOST_PLATFORMS.windows;
  const name = SAFE_SHELL_WORD.test(serverName)
    ? serverName
    : toShellArgument(serverName, isWindows);
  return `claude mcp add --scope user ${name} -- ${toShellArgument(binaryPath, isWindows)}`;
}

function codexToml({ serverName, binaryPath }: SnippetInput): string {
  return [
    `[mcp_servers.${toTomlKey(serverName)}]`,
    `command = ${toTomlString(binaryPath)}`
  ].join('\n');
}

/** The exact text the user pastes for `client`, with the real path filled in. */
export function buildAgentSnippet(
  client: AgentClient,
  input: SnippetInput
): AgentSnippet {
  const { serverName, binaryPath } = input;
  switch (client) {
    case 'claudeCode':
      return { language: 'shell', code: claudeCodeCommand(input) };
    case 'claudeDesktop':
    case 'cursor':
      return {
        language: 'json',
        code: json({
          mcpServers: { [serverName]: { command: binaryPath, args: [] } }
        })
      };
    case 'vscode':
      return {
        language: 'json',
        code: json({
          servers: {
            [serverName]: { type: 'stdio', command: binaryPath, args: [] }
          }
        })
      };
    case 'opencode':
      return {
        language: 'json',
        code: json({
          $schema: 'https://opencode.ai/config.json',
          mcp: {
            [serverName]: {
              type: 'local',
              command: [binaryPath],
              enabled: true
            }
          }
        })
      };
    case 'codex':
      return { language: 'toml', code: codexToml(input) };
  }
}

/**
 * Configuration file the snippet goes into, written the way the user would
 * type it on their OS. `null` when the client is configured by a command.
 */
export function agentConfigLocation(
  client: AgentClient,
  platform: HostPlatform
): string | null {
  const isWindows = platform === HOST_PLATFORMS.windows;
  const home = (path: string) =>
    isWindows ? `%USERPROFILE%\\${path.replace(/\//g, '\\')}` : `~/${path}`;
  switch (client) {
    case 'claudeCode':
      return null;
    case 'claudeDesktop':
      if (platform === HOST_PLATFORMS.macos) {
        return '~/Library/Application Support/Claude/claude_desktop_config.json';
      }
      return isWindows
        ? '%APPDATA%\\Claude\\claude_desktop_config.json'
        : '~/.config/Claude/claude_desktop_config.json';
    case 'cursor':
      return home('.cursor/mcp.json');
    case 'vscode':
      return '.vscode/mcp.json';
    case 'opencode':
      return home('.config/opencode/opencode.json');
    case 'codex':
      return home('.codex/config.toml');
  }
}
