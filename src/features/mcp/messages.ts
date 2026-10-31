import type { AgentClient } from './model/agent-snippets';
import type { AgentSetupPromptCopy } from './model/agent-setup-prompt';
import type { ToolKind } from './model/tool-groups';

interface AgentGuideCopy {
  label: string;
  /** Numbered steps; `location` is the config file for this OS, if any. */
  steps: (location: string | null) => ReadonlyArray<string>;
}

const agents: Record<AgentClient, AgentGuideCopy> = {
  claudeCode: {
    label: 'Claude Code',
    steps: () => [
      'Open a terminal where the `claude` command is available.',
      'Run this command. `--scope user` makes notacion available in every project; use `--scope project` to share it through a repository’s `.mcp.json` instead.',
      'Start a new Claude Code session and run `/mcp` to check that notacion is connected.'
    ]
  },
  claudeDesktop: {
    label: 'Claude Desktop',
    steps: location => [
      `In Claude Desktop open Settings → Developer → Edit Config. It opens \`${location ?? ''}\`.`,
      'Add the notacion entry inside `"mcpServers"`, next to any servers already there.',
      'Quit Claude Desktop completely and open it again. The notacion tools appear in the tools menu of a new chat.'
    ]
  },
  cursor: {
    label: 'Cursor',
    steps: location => [
      `Open \`${location ?? ''}\` (create it if it does not exist). For one project only, use \`.cursor/mcp.json\` in that project.`,
      'Add the notacion entry inside `"mcpServers"` and save.',
      'Open Cursor Settings → MCP and check that notacion is enabled.'
    ]
  },
  vscode: {
    label: 'VS Code',
    steps: location => [
      `Create \`${location ?? ''}\` in your workspace, or run “MCP: Open User Configuration” from the Command Palette to use it everywhere.`,
      'Add the notacion entry inside `"servers"` and save. Click Start above the entry if VS Code asks.',
      'Open Copilot Chat in Agent mode and turn on the notacion tools in the tools picker.'
    ]
  },
  opencode: {
    label: 'opencode',
    steps: location => [
      `Open \`${location ?? ''}\` for every project, or \`opencode.json\` in a project root.`,
      'Add the notacion entry inside `"mcp"`, next to any servers already there.',
      'Restart opencode. The notacion tools are offered to the agent automatically.'
    ]
  },
  codex: {
    label: 'Codex CLI',
    steps: location => [
      `Open \`${location ?? ''}\` (create it if it does not exist). The Codex IDE extension reads the same file.`,
      'Add this table at the end of the file and save.',
      'Start a new Codex session and run `/mcp` to see the notacion tools.'
    ]
  }
};

const setupPrompt: AgentSetupPromptCopy = {
  goal: 'Connect the notacion MCP server (local notes app) to the coding agent you are running in.',
  identify: clientNames =>
    `First, identify which of these clients you are running in: ${clientNames}. If you are none of them, say so and stop without changing anything.`,
  rulesTitle: 'Rules:',
  rules: [
    'Preserve all existing configuration and every other MCP server. Only add or update the `notacion` entry.',
    'Create the configuration file (and its folder) if it does not exist.',
    'Keep the file valid JSON or TOML after your edit.',
    'Never print, copy or change secrets (API keys, tokens, environment values) you find in the file.',
    'Use the server command exactly as written below.'
  ],
  clientsTitle: 'Follow only the section for your client:',
  verifyLabel: 'Verify:',
  report:
    'When you are done, report exactly what you changed (the command you ran, or the file and the entry you added or updated) and tell me how to verify it.',
  clients: {
    claudeCode: {
      name: 'Claude Code',
      action: () =>
        'Run this command (user scope, so notacion works in every project). If it reports that notacion already exists, remove that entry with `claude mcp remove` (same name and scope) and run it again.',
      verify:
        'ask me to start a new Claude Code session and run `/mcp`; notacion should be listed as connected.'
    },
    claudeDesktop: {
      name: 'Claude Desktop',
      action: location =>
        `Edit \`${location ?? ''}\` and merge this into it, keeping every other entry inside \`"mcpServers"\`:`,
      verify:
        'ask me to quit Claude Desktop completely and open it again; the notacion tools appear in the tools menu of a new chat.'
    },
    cursor: {
      name: 'Cursor',
      action: location =>
        `Edit \`${location ?? ''}\` and merge this into it, keeping every other entry inside \`"mcpServers"\`:`,
      verify:
        'ask me to open Cursor Settings → MCP and check that notacion is enabled.'
    },
    vscode: {
      name: 'VS Code (GitHub Copilot)',
      action: location =>
        `Edit \`${location ?? ''}\` in the workspace (or the user configuration from “MCP: Open User Configuration”) and merge this into it, keeping every other entry inside \`"servers"\`:`,
      verify:
        'ask me to open Copilot Chat in Agent mode, start the server if asked, and turn on the notacion tools in the tools picker.'
    },
    opencode: {
      name: 'opencode',
      action: location =>
        `Edit \`${location ?? ''}\` and merge this into it, keeping every other entry inside \`"mcp"\` (keep an existing \`$schema\`):`,
      verify:
        'ask me to restart opencode; the notacion tools are offered automatically.'
    },
    codex: {
      name: 'Codex (CLI or IDE extension)',
      action: location =>
        `Edit \`${location ?? ''}\` and add or replace this table, leaving every other table untouched:`,
      verify:
        'ask me to start a new Codex session and run `/mcp` to see the notacion tools.'
    }
  }
};

const toolKinds: Record<
  ToolKind,
  { title: string; badge: string; description: string }
> = {
  read: {
    title: 'Read',
    badge: 'Read-only',
    description: 'Look things up. They never change your notes.'
  },
  write: {
    title: 'Write',
    badge: 'Writes',
    description: 'Create, append, rename and move. Nothing is removed.'
  },
  destructive: {
    title: 'Destructive',
    badge: 'Destructive',
    description:
      'Delete or overwrite. Keep your agent’s confirmation prompts on for these.'
  }
};

export const mcpMessages = {
  intro:
    'MCP (Model Context Protocol) lets AI agents use notacion’s tools to search, read and edit your notes. The server runs on this computer and works directly on your local notes database.',
  loading: 'Loading the MCP setup…',
  loadFailed: 'The MCP setup could not be loaded.',
  retry: 'Try again',
  status: {
    ready: 'Ready',
    missing: 'Server not found',
    notExecutable: 'Not executable',
    missingHint:
      'Build it with `pnpm mcp:build` from the notacion repository (or reinstall the app), then check again.',
    notExecutableHint: (path: string) =>
      `Make it executable, for example with \`chmod +x "${path}"\`, then check again.`,
    checkAgain: 'Check again',
    summary: (version: string, toolCount: number) =>
      `notacion MCP ${version} · ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`
  },
  paths: {
    label: 'Locations',
    binary: 'Server',
    database: 'Notes database',
    databaseHint:
      'Agents use this database by default. Set NOTACION_DB_PATH in the agent’s server environment to use another one.'
  },
  connect: {
    title: 'Set up manually',
    description:
      'Prefer to do it yourself? Choose your coding agent and follow its steps.',
    pickerLabel: 'Coding agent',
    stepsLabel: (agent: string) => `Steps for ${agent}`,
    snippetLabel: (agent: string) => `Configuration for ${agent}`,
    languages: { shell: 'Terminal', json: 'JSON', toml: 'TOML' },
    agents,
    askAgent: {
      title: 'Ask your agent',
      description:
        'Paste this prompt into any supported coding agent. It finds out which client it is running in and adds notacion to its configuration for you.',
      caption: 'Prompt',
      promptLabel: 'Setup prompt for your coding agent',
      prompt: setupPrompt
    }
  },
  tools: {
    title: 'Tools',
    count: (value: number) => `${value} ${value === 1 ? 'tool' : 'tools'}`,
    kinds: toolKinds,
    showDetails: (count: number) =>
      count === 0
        ? 'Show details'
        : `Show details · ${count} ${count === 1 ? 'input' : 'inputs'}`,
    hideDetails: 'Hide details',
    inputsLabel: (tool: string) => `Inputs of ${tool}`,
    noInputs: 'No inputs.',
    required: 'required',
    optional: 'optional'
  },
  safety: {
    title: 'Before you connect',
    points: [
      'Destructive tools can permanently delete notes and groups, and update_note replaces a note’s whole content.',
      'The agent edits the same local database as this app. Changes show up here within about a second.',
      'Edits never silently overwrite yours: update_note needs the note’s current version and fails with a conflict if you changed it meanwhile.',
      'Notes an agent reads are sent to its AI provider, like any other context you give it.'
    ]
  },
  prompts: {
    title: 'Try it',
    description: 'Once connected, ask your agent things like:',
    examples: [
      'Summarize my notes in the Work group.',
      'Find my notes about onboarding and link the related ones with [[...]] references.',
      'Append today’s meeting notes to [[Weekly sync]].',
      'Create a note called “Reading list” in my Personal group with five book ideas.',
      'Which notes link to [[Product vision]]? Give me a one-line summary of each.',
      'Show my knowledge graph around [[Roadmap]] and suggest missing links.'
    ]
  },
  copy: {
    copy: 'Copy',
    copied: 'Copied',
    copyLabel: (what: string) => `Copy ${what}`,
    copiedAnnouncement: 'Copied to the clipboard.',
    failedAnnouncement: 'Copying failed. Select the text and copy it manually.',
    binaryPath: 'server path',
    databasePath: 'database path',
    snippet: 'configuration',
    setupPrompt: 'setup prompt',
    prompt: 'prompt'
  }
} as const;
