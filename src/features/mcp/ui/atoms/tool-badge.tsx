import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import type { ToolKind } from '../../model/tool-groups';
import './tool-badge.css';

const KIND_ICONS: Record<ToolKind, IconName> = {
  read: 'eye',
  write: 'pencil',
  destructive: 'trash'
};

export interface ToolBadgeProps {
  kind: ToolKind;
  /** Visible text; the colour is never the only signal. */
  label: string;
}

export function ToolBadge({ kind, label }: ToolBadgeProps) {
  return (
    <span className={`tool-badge tool-badge--${kind}`}>
      <Icon name={KIND_ICONS[kind]} size={12} />
      {label}
    </span>
  );
}
