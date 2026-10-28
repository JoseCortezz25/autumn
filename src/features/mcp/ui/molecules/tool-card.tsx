import { useId, useState } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { McpToolDto } from '../../api/mcp.contracts';
import type { ToolKind } from '../../model/tool-groups';
import { InlineCodeText } from '../atoms/inline-code-text';
import { ToolBadge } from '../atoms/tool-badge';
import './tool-card.css';

export interface ToolCardCopy {
  badge: string;
  showDetails: (inputCount: number) => string;
  hideDetails: string;
  inputsLabel: (tool: string) => string;
  noInputs: string;
  required: string;
  optional: string;
}

export interface ToolCardProps {
  tool: McpToolDto;
  kind: ToolKind;
  copy: ToolCardCopy;
}

/** One MCP tool; expands to the full description and its inputs. */
export function ToolCard({ tool, kind, copy }: ToolCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const detailsId = useId();
  const nameId = useId();

  return (
    <article className={`tool-card tool-card--${kind}`}>
      <header className="tool-card__header">
        <div className="tool-card__names">
          <code className="tool-card__name" id={nameId}>
            {tool.name}
          </code>
          <span className="tool-card__title">{tool.title}</span>
        </div>
        <ToolBadge kind={kind} label={copy.badge} />
      </header>
      <p
        className={
          isExpanded
            ? 'tool-card__description'
            : 'tool-card__description tool-card__description--clamped'
        }
      >
        <InlineCodeText text={tool.description} />
      </p>
      <button
        type="button"
        className="tool-card__toggle"
        aria-expanded={isExpanded}
        aria-controls={detailsId}
        aria-describedby={nameId}
        onClick={() => setIsExpanded(value => !value)}
      >
        <Icon name="chevronRight" size={13} />
        {isExpanded ? copy.hideDetails : copy.showDetails(tool.inputs.length)}
      </button>
      <div id={detailsId} className="tool-card__details" hidden={!isExpanded}>
        {tool.inputs.length === 0 ? (
          <p className="tool-card__empty">{copy.noInputs}</p>
        ) : (
          <dl
            className="tool-card__inputs"
            aria-label={copy.inputsLabel(tool.name)}
          >
            {tool.inputs.map(input => (
              <div className="tool-card__input" key={input.name}>
                <dt>
                  <code className="tool-card__input-name">{input.name}</code>
                  <span className="tool-card__input-type">{input.type}</span>
                  <span
                    className={
                      input.isRequired
                        ? 'tool-card__requirement tool-card__requirement--required'
                        : 'tool-card__requirement'
                    }
                  >
                    {input.isRequired ? copy.required : copy.optional}
                  </span>
                </dt>
                <dd>{input.description}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </article>
  );
}
