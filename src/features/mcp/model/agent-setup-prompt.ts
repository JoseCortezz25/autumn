import {
  AGENT_CLIENTS,
  agentConfigLocation,
  buildAgentSnippet
} from './agent-snippets';
import type { AgentClient, SnippetInput } from './agent-snippets';

/**
 * "Ask your agent": one prompt the user pastes into any coding agent so it
 * configures itself. Every per-client command, path and entry comes from
 * the same builders the per-agent tabs render (`buildAgentSnippet`,
 * `agentConfigLocation`), so the prompt can never drift from them. It only
 * carries the sidecar command, never the notes database path.
 */

export interface AgentPromptClientCopy {
  /** Name the agent recognises itself by (`VS Code (GitHub Copilot)`). */
  name: string;
  /** What to do with the snippet; `location` is the file, if any. */
  action: (location: string | null) => string;
  /** How the user checks the result. */
  verify: string;
}

export interface AgentSetupPromptCopy {
  goal: string;
  identify: (clientNames: string) => string;
  rulesTitle: string;
  rules: ReadonlyArray<string>;
  clientsTitle: string;
  verifyLabel: string;
  report: string;
  clients: Readonly<Record<AgentClient, AgentPromptClientCopy>>;
}

function fenced(language: string, code: string): string {
  return ['```' + language, code, '```'].join('\n');
}

/** The full prompt, in a stable order (`AGENT_CLIENTS`). */
export function buildAgentSetupPrompt(
  input: SnippetInput,
  copy: AgentSetupPromptCopy
): string {
  const names = AGENT_CLIENTS.map(client => copy.clients[client].name);
  const sections = AGENT_CLIENTS.map(client => {
    const clientCopy = copy.clients[client];
    const snippet = buildAgentSnippet(client, input);
    const location = agentConfigLocation(client, input.platform);
    return [
      `## ${clientCopy.name}`,
      clientCopy.action(location),
      fenced(snippet.language, snippet.code),
      `${copy.verifyLabel} ${clientCopy.verify}`
    ].join('\n\n');
  });
  return [
    copy.goal,
    copy.identify(names.join(', ')),
    [copy.rulesTitle, ...copy.rules.map(rule => `- ${rule}`)].join('\n'),
    copy.clientsTitle,
    ...sections,
    copy.report
  ].join('\n\n');
}
