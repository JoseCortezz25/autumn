import type { ReactNode } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './code-snippet.css';

export interface CodeSnippetProps {
  /** Accessible name of the scrollable code region. */
  label: string;
  /** Header caption, e.g. "Terminal" or a file name. */
  caption: string;
  isCommand: boolean;
  code: string;
  action: ReactNode;
  /** Header icon; defaults to a terminal (commands) or code glyph. */
  captionIcon?: IconName;
  /** Prose-like text (a prompt): wrap lines and cap the height. */
  isProse?: boolean;
}

export function CodeSnippet({
  label,
  caption,
  isCommand,
  code,
  action,
  captionIcon,
  isProse = false
}: CodeSnippetProps) {
  const bodyClasses = ['code-snippet__body'];
  if (isCommand || isProse) {
    bodyClasses.push('code-snippet__body--wrap');
  }
  if (isProse) {
    bodyClasses.push('code-snippet__body--prose');
  }
  return (
    <figure className="code-snippet">
      <figcaption className="code-snippet__header">
        <span className="code-snippet__caption">
          <Icon
            name={captionIcon ?? (isCommand ? 'terminal' : 'code')}
            size={13}
          />
          <span>{caption}</span>
        </span>
        {action}
      </figcaption>
      <pre
        className={bodyClasses.join(' ')}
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
