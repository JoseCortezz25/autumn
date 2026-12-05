import { describe, expect, it } from 'vitest';
import {
  AGENT_CLIENTS,
  agentConfigLocation,
  buildAgentSnippet,
  toHostPlatform
} from './agent-snippets';
import type { SnippetInput } from './agent-snippets';

const MAC: SnippetInput = {
  serverName: 'autumn',
  binaryPath: '/Applications/autumn.app/Contents/MacOS/autumn-mcp',
  platform: 'macos'
};

const SPACED: SnippetInput = {
  serverName: 'autumn',
  binaryPath: "/Users/o'neil/My Apps/autumn-mcp",
  platform: 'linux'
};

const WINDOWS: SnippetInput = {
  serverName: 'autumn',
  binaryPath: 'C:\\Program Files\\autumn\\autumn-mcp.exe',
  platform: 'windows'
};

describe('buildAgentSnippet', () => {
  it('Claude Code: a user-scoped `claude mcp add` command', () => {
    expect(buildAgentSnippet('claudeCode', MAC)).toEqual({
      language: 'shell',
      code: "claude mcp add --scope user autumn -- '/Applications/autumn.app/Contents/MacOS/autumn-mcp'"
    });
    expect(buildAgentSnippet('claudeCode', SPACED).code).toBe(
      "claude mcp add --scope user autumn -- '/Users/o'\\''neil/My Apps/autumn-mcp'"
    );
    expect(buildAgentSnippet('claudeCode', WINDOWS).code).toBe(
      'claude mcp add --scope user autumn -- "C:\\Program Files\\autumn\\autumn-mcp.exe"'
    );
  });

  it('Claude Desktop and Cursor: `mcpServers` entries', () => {
    for (const client of ['claudeDesktop', 'cursor'] as const) {
      const snippet = buildAgentSnippet(client, WINDOWS);
      expect(snippet.language).toBe('json');
      expect(JSON.parse(snippet.code)).toEqual({
        mcpServers: { autumn: { command: WINDOWS.binaryPath, args: [] } }
      });
      expect(snippet.code).toContain(
        '"C:\\\\Program Files\\\\autumn\\\\autumn-mcp.exe"'
      );
    }
  });

  it('VS Code: `servers` with an explicit stdio type', () => {
    const snippet = buildAgentSnippet('vscode', SPACED);
    expect(JSON.parse(snippet.code)).toEqual({
      servers: {
        autumn: { type: 'stdio', command: SPACED.binaryPath, args: [] }
      }
    });
  });

  it('opencode: a local server whose command is an array', () => {
    const snippet = buildAgentSnippet('opencode', MAC);
    expect(JSON.parse(snippet.code)).toEqual({
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        autumn: { type: 'local', command: [MAC.binaryPath], enabled: true }
      }
    });
  });

  it('Codex CLI: an `mcp_servers` TOML table', () => {
    expect(buildAgentSnippet('codex', MAC)).toEqual({
      language: 'toml',
      code: '[mcp_servers.autumn]\ncommand = "/Applications/autumn.app/Contents/MacOS/autumn-mcp"'
    });
    expect(buildAgentSnippet('codex', WINDOWS).code).toBe(
      '[mcp_servers.autumn]\ncommand = "C:\\\\Program Files\\\\autumn\\\\autumn-mcp.exe"'
    );
  });

  it('quotes a server name that needs it', () => {
    expect(
      buildAgentSnippet('claudeCode', { ...MAC, serverName: 'my notes' }).code
    ).toMatch(/^claude mcp add --scope user 'my notes' -- /);
  });

  it('keeps quotes in paths valid in every JSON snippet', () => {
    const quoted = {
      ...SPACED,
      binaryPath: '/tmp/a "quoted" dir/autumn-mcp'
    };
    for (const client of AGENT_CLIENTS) {
      const snippet = buildAgentSnippet(client, quoted);
      if (snippet.language === 'json') {
        expect(JSON.stringify(JSON.parse(snippet.code))).toContain(
          JSON.stringify(quoted.binaryPath)
        );
      }
    }
  });
});

describe('agentConfigLocation', () => {
  it('uses OS-specific locations', () => {
    expect(agentConfigLocation('claudeDesktop', 'macos')).toBe(
      '~/Library/Application Support/Claude/claude_desktop_config.json'
    );
    expect(agentConfigLocation('claudeDesktop', 'windows')).toBe(
      '%APPDATA%\\Claude\\claude_desktop_config.json'
    );
    expect(agentConfigLocation('cursor', 'linux')).toBe('~/.cursor/mcp.json');
    expect(agentConfigLocation('codex', 'windows')).toBe(
      '%USERPROFILE%\\.codex\\config.toml'
    );
    expect(agentConfigLocation('opencode', 'macos')).toBe(
      '~/.config/opencode/opencode.json'
    );
    expect(agentConfigLocation('vscode', 'windows')).toBe('.vscode/mcp.json');
    expect(agentConfigLocation('claudeCode', 'macos')).toBeNull();
  });
});

describe('toHostPlatform', () => {
  it('maps unknown platforms to other', () => {
    expect(toHostPlatform('windows')).toBe('windows');
    expect(toHostPlatform('freebsd')).toBe('other');
  });
});
