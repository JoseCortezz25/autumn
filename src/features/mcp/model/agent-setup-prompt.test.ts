import { describe, expect, it } from 'vitest';
import { mcpMessages } from '../messages';
import { buildAgentSetupPrompt } from './agent-setup-prompt';
import {
  AGENT_CLIENTS,
  agentConfigLocation,
  buildAgentSnippet
} from './agent-snippets';
import type { SnippetInput } from './agent-snippets';

const copy = mcpMessages.connect.askAgent.prompt;

const MAC: SnippetInput = {
  serverName: 'notacion',
  binaryPath: '/Applications/notacion.app/Contents/MacOS/notacion-mcp',
  platform: 'macos'
};

const WINDOWS: SnippetInput = {
  serverName: 'notacion',
  binaryPath: 'C:\\Program Files\\notacion\\notacion-mcp.exe',
  platform: 'windows'
};

const LINUX: SnippetInput = {
  serverName: 'notacion',
  binaryPath: "/home/o'neil/My Apps/notacion-mcp",
  platform: 'linux'
};

describe('buildAgentSetupPrompt', () => {
  it('names every supported client and tells others to stop', () => {
    const prompt = buildAgentSetupPrompt(MAC, copy);
    for (const client of AGENT_CLIENTS) {
      expect(prompt).toContain(`## ${copy.clients[client].name}`);
    }
    expect(prompt).toContain('If you are none of them, say so and stop');
  });

  it('embeds the exact snippet and file of each client, per platform', () => {
    for (const input of [MAC, WINDOWS, LINUX]) {
      const prompt = buildAgentSetupPrompt(input, copy);
      for (const client of AGENT_CLIENTS) {
        const snippet = buildAgentSnippet(client, input);
        expect(prompt).toContain(
          ['```' + snippet.language, snippet.code, '```'].join('\n')
        );
        const location = agentConfigLocation(client, input.platform);
        if (location) {
          expect(prompt).toContain(`\`${location}\``);
        }
      }
    }
  });

  it('uses the same command path the setup tabs show', () => {
    const prompt = buildAgentSetupPrompt(MAC, copy);
    expect(prompt).toContain(
      "claude mcp add --scope user notacion -- '/Applications/notacion.app/Contents/MacOS/notacion-mcp'"
    );
    expect(prompt).toContain(
      'command = "/Applications/notacion.app/Contents/MacOS/notacion-mcp"'
    );
    expect(
      buildAgentSetupPrompt(WINDOWS, copy).includes(
        '"C:\\\\Program Files\\\\notacion\\\\notacion-mcp.exe"'
      )
    ).toBe(true);
  });

  it('requires preserving config and secrets, then verifying and reporting', () => {
    const prompt = buildAgentSetupPrompt(LINUX, copy);
    expect(prompt).toContain('Preserve all existing configuration');
    expect(prompt).toContain('Create the configuration file');
    expect(prompt).toContain('valid JSON or TOML');
    expect(prompt).toContain('Never print, copy or change secrets');
    expect(prompt.match(/^Verify: /gm)).toHaveLength(AGENT_CLIENTS.length);
    expect(prompt.trimEnd().endsWith(copy.report)).toBe(true);
  });

  it('never mentions the notes database', () => {
    for (const input of [MAC, WINDOWS, LINUX]) {
      const prompt = buildAgentSetupPrompt(input, copy);
      expect(prompt).not.toMatch(/\.db\b|NOTACION_DB_PATH|database/i);
    }
  });

  it('is stable: the same input gives the same prompt', () => {
    const first = buildAgentSetupPrompt(WINDOWS, copy);
    expect(buildAgentSetupPrompt({ ...WINDOWS }, copy)).toBe(first);
    expect(first.startsWith(copy.goal)).toBe(true);
    const order = AGENT_CLIENTS.map(client =>
      first.indexOf(`## ${copy.clients[client].name}`)
    );
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
