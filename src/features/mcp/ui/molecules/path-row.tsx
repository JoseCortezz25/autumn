import type { ReactNode } from 'react';
import './path-row.css';

export interface PathRowProps {
  label: string;
  path: string;
  /** Copy control rendered at the end of the row. */
  action: ReactNode;
  hint?: string;
}

export function PathRow({ label, path, action, hint }: PathRowProps) {
  return (
    <div className="path-row">
      <dt className="path-row__label">{label}</dt>
      <dd className="path-row__value">
        <code className="path-row__path">{path}</code>
        {action}
      </dd>
      {hint ? <dd className="path-row__hint">{hint}</dd> : null}
    </div>
  );
}
