import type { ReactNode } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import './code-snippet.css';

export interface CodeSnippetProps {
  /** Accessible name of the scrollable code region. */
  label: string;
  /** Header caption, e.g. "Terminal" or a file name. */
  caption: string;
  isCommand: boolean;
  code: string;
  action: ReactNode;
}

export function CodeSnippet({
  label,
  caption,
  isCommand,
  code,
  action
}: CodeSnippetProps) {
  return (
    <figure className="code-snippet">
      <figcaption className="code-snippet__header">
        <span className="code-snippet__caption">
          <Icon name={isCommand ? 'terminal' : 'code'} size={13} />
          <span>{caption}</span>
        </span>
        {action}
      </figcaption>
      <pre
        className={
          isCommand
            ? 'code-snippet__body code-snippet__body--wrap'
            : 'code-snippet__body'
        }
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        <code>
          {isCommand ? (
            <span className="code-snippet__prompt" aria-hidden="true">
              ${' '}
            </span>
          ) : null}
          {code}
        </code>
      </pre>
    </figure>
  );
}
