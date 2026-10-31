import { useId, useMemo, useState } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import type { McpSetupDto } from '../../api/mcp.contracts';
import { useCopyFeedback } from '../../hooks/use-copy-feedback';
import { useMcpSetup } from '../../hooks/use-mcp-setup';
import {
  AGENT_CLIENTS,
  agentConfigLocation,
  buildAgentSnippet,
  toHostPlatform
} from '../../model/agent-snippets';
import type { AgentClient } from '../../model/agent-snippets';
import { buildAgentSetupPrompt } from '../../model/agent-setup-prompt';
import { groupToolsByKind } from '../../model/tool-groups';
import { mcpMessages } from '../../messages';
import { InlineCodeText } from '../atoms/inline-code-text';
import { StatusPill } from '../atoms/status-pill';
import { AgentPicker } from '../molecules/agent-picker';
import type { AgentPickerOption } from '../molecules/agent-picker';
import { CodeSnippet } from '../molecules/code-snippet';
import { CopyButton } from '../molecules/copy-button';
import { PathRow } from '../molecules/path-row';
import { ToolCard } from '../molecules/tool-card';
import './mcp-setup-panel.css';

const { copy: copyMessages } = mcpMessages;

const ASK_AGENT = 'askAgent';

/** "Ask your agent" (one prompt for any client) or a specific client. */
type ConnectOption = typeof ASK_AGENT | AgentClient;

const CONNECT_OPTIONS: ReadonlyArray<AgentPickerOption<ConnectOption>> = [
  {
    value: ASK_AGENT,
    label: mcpMessages.connect.askAgent.label,
    icon: 'sparkles'
  },
  ...AGENT_CLIENTS.map(value => ({
    value,
    label: mcpMessages.connect.agents[value].label
  }))
];

const COPY_IDS = {
  binary: 'binary',
  database: 'database',
  snippet: 'snippet',
  setupPrompt: 'setup-prompt',
  prompt: (index: number) => `prompt-${index}`
} as const;

/** Settings → AI / MCP: status, per-agent setup, tool catalogue, examples. */
export function McpSetupPanel() {
  const { setup, status, reload } = useMcpSetup();

  if (!setup) {
    return (
      <div className="mcp-setup__loading" role="status">
        <p>
          {status === 'error' ? mcpMessages.loadFailed : mcpMessages.loading}
        </p>
        {status === 'error' ? (
          <Button size="sm" onClick={reload}>
            {mcpMessages.retry}
          </Button>
        ) : null}
      </div>
    );
  }
  return <McpSetupContent setup={setup} onReload={reload} />;
}

interface McpSetupContentProps {
  setup: McpSetupDto;
  onReload: () => void;
}

function McpSetupContent({ setup, onReload }: McpSetupContentProps) {
  const ids = useId();
  const [option, setOption] = useState<ConnectOption>(ASK_AGENT);
  const agent: AgentClient = option === ASK_AGENT ? 'claudeCode' : option;
  const { copiedId, lastOutcome, copy } = useCopyFeedback();
  const platform = toHostPlatform(setup.platform);
  const { binary, manifest } = setup;
  const isReady = binary.isFound && binary.isExecutable;

  const snippetInput = useMemo(
    () => ({ serverName: manifest.name, binaryPath: binary.path, platform }),
    [manifest.name, binary.path, platform]
  );
  const snippet = useMemo(
    () => buildAgentSnippet(agent, snippetInput),
    [agent, snippetInput]
  );
  const setupPrompt = useMemo(
    () =>
      buildAgentSetupPrompt(snippetInput, mcpMessages.connect.askAgent.prompt),
    [snippetInput]
  );
  const location = agentConfigLocation(agent, platform);
  const agentCopy = mcpMessages.connect.agents[agent];
  const toolGroups = useMemo(
    () => groupToolsByKind(manifest.tools),
    [manifest.tools]
  );

  const tabId = (value: ConnectOption) => `${ids}-agent-${value}`;
  const agentPanelId = `${ids}-agent-panel`;
  const sectionId = (name: string) => `${ids}-${name}`;

  const copyButton = (id: string, subject: string, text: string) => (
    <CopyButton
      copyText={copyMessages.copy}
      copiedText={copyMessages.copied}
      subject={subject}
      isCopied={copiedId === id}
      onCopy={() => copy(id, text)}
    />
  );

  const statusLabel = isReady
    ? mcpMessages.status.ready
    : binary.isFound
      ? mcpMessages.status.notExecutable
      : mcpMessages.status.missing;

  return (
    <div className="mcp-setup">
      <p className="mcp-setup__intro">{mcpMessages.intro}</p>

      <section
        className={
          isReady ? 'mcp-setup__status' : 'mcp-setup__status is-problem'
        }
        aria-labelledby={sectionId('status')}
      >
        <div className="mcp-setup__status-row">
          <StatusPill
            tone={isReady ? 'ready' : 'problem'}
            label={statusLabel}
          />
          <h4 className="mcp-setup__status-summary" id={sectionId('status')}>
            {mcpMessages.status.summary(
              manifest.version,
              manifest.tools.length
            )}
          </h4>
        </div>
        {isReady ? null : (
          <div className="mcp-setup__fix">
            <p>
              <InlineCodeText
                text={
                  binary.isFound
                    ? mcpMessages.status.notExecutableHint(binary.path)
                    : mcpMessages.status.missingHint
                }
              />
            </p>
            <Button size="sm" onClick={onReload}>
              {mcpMessages.status.checkAgain}
            </Button>
          </div>
        )}
        <dl className="mcp-setup__paths" aria-label={mcpMessages.paths.label}>
          <PathRow
            label={mcpMessages.paths.binary}
            path={binary.path}
            action={copyButton(
              COPY_IDS.binary,
              copyMessages.binaryPath,
              binary.path
            )}
          />
          <PathRow
            label={mcpMessages.paths.database}
            path={setup.databasePath}
            hint={mcpMessages.paths.databaseHint}
            action={copyButton(
              COPY_IDS.database,
              copyMessages.databasePath,
              setup.databasePath
            )}
          />
        </dl>
      </section>

      <section
        className="mcp-setup__section"
        aria-labelledby={sectionId('connect')}
      >
        <h4 className="mcp-setup__heading" id={sectionId('connect')}>
          {mcpMessages.connect.title}
        </h4>
        <AgentPicker
          options={CONNECT_OPTIONS}
          value={option}
          ariaLabel={mcpMessages.connect.pickerLabel}
          tabId={tabId}
          panelId={agentPanelId}
          onChange={setOption}
        />
        <div
          className="mcp-setup__agent"
          id={agentPanelId}
          role="tabpanel"
          aria-labelledby={tabId(option)}
        >
          {option === ASK_AGENT ? (
            <>
              <p className="mcp-setup__lead">
                {mcpMessages.connect.askAgent.description}
              </p>
              <CodeSnippet
                label={mcpMessages.connect.askAgent.promptLabel}
                caption={mcpMessages.connect.askAgent.caption}
                captionIcon="sparkles"
                isCommand={false}
                isProse
                code={setupPrompt}
                action={copyButton(
                  COPY_IDS.setupPrompt,
                  copyMessages.setupPrompt,
                  setupPrompt
                )}
              />
            </>
          ) : (
            <>
              <ol
                className="mcp-setup__steps"
                aria-label={mcpMessages.connect.stepsLabel(agentCopy.label)}
              >
                {agentCopy.steps(location).map(step => (
                  <li key={step}>
                    <InlineCodeText text={step} />
                  </li>
                ))}
              </ol>
              <CodeSnippet
                label={mcpMessages.connect.snippetLabel(agentCopy.label)}
                caption={
                  location ?? mcpMessages.connect.languages[snippet.language]
                }
                isCommand={snippet.language === 'shell'}
                code={snippet.code}
                action={copyButton(
                  COPY_IDS.snippet,
                  copyMessages.snippet,
                  snippet.code
                )}
              />
            </>
          )}
        </div>
      </section>

      <section
        className="mcp-setup__section"
        aria-labelledby={sectionId('tools')}
      >
        <h4 className="mcp-setup__heading" id={sectionId('tools')}>
          {mcpMessages.tools.title}
          <span className="mcp-setup__count">
            {mcpMessages.tools.count(manifest.tools.length)}
          </span>
        </h4>
        {toolGroups.map(group => {
          const kindCopy = mcpMessages.tools.kinds[group.kind];
          const groupId = sectionId(`tools-${group.kind}`);
          return (
            <section
              key={group.kind}
              className="mcp-setup__tool-group"
              aria-labelledby={groupId}
            >
              <header className="mcp-setup__tool-group-header">
                <h5 className="mcp-setup__subheading" id={groupId}>
                  {kindCopy.title}
                  <span className="mcp-setup__count">{group.tools.length}</span>
                </h5>
                <p className="mcp-setup__muted">{kindCopy.description}</p>
              </header>
              <div className="mcp-setup__tool-grid">
                {group.tools.map(tool => (
                  <ToolCard
                    key={tool.name}
                    tool={tool}
                    kind={group.kind}
                    copy={{ ...mcpMessages.tools, badge: kindCopy.badge }}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </section>

      <aside
        className="mcp-setup__safety"
        aria-labelledby={sectionId('safety')}
      >
        <h4 className="mcp-setup__safety-title" id={sectionId('safety')}>
          <Icon name="alert" size={14} />
          {mcpMessages.safety.title}
        </h4>
        <ul>
          {mcpMessages.safety.points.map(point => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </aside>

      <section
        className="mcp-setup__section"
        aria-labelledby={sectionId('prompts')}
      >
        <h4 className="mcp-setup__heading" id={sectionId('prompts')}>
          {mcpMessages.prompts.title}
        </h4>
        <p className="mcp-setup__muted">{mcpMessages.prompts.description}</p>
        <ul className="mcp-setup__prompts">
          {mcpMessages.prompts.examples.map((prompt, index) => (
            <li key={prompt} className="mcp-setup__prompt">
              <span className="mcp-setup__prompt-text">{prompt}</span>
              {copyButton(COPY_IDS.prompt(index), copyMessages.prompt, prompt)}
            </li>
          ))}
        </ul>
      </section>

      <p
        className={
          lastOutcome?.outcome === 'failed'
            ? 'mcp-setup__announcer is-visible'
            : 'mcp-setup__announcer'
        }
        role="status"
        aria-live="polite"
      >
        {lastOutcome === null
          ? ''
          : lastOutcome.outcome === 'copied'
            ? copyMessages.copiedAnnouncement
            : copyMessages.failedAnnouncement}
      </p>
    </div>
  );
}
