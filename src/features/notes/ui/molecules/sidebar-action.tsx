import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './sidebar-action.css';

export interface SidebarActionProps {
  icon: IconName;
  label: string;
  /** Shortcut shown on hover/focus (`⌘N`). */
  shortcutHint?: string;
  /** `aria-keyshortcuts` of the action. */
  keyShortcuts?: string;
  /** Tooltip (defaults to the label). */
  tooltip?: string;
  onClick: () => void;
}

/** Quiet full-width row with an icon and a label ("New note", "New group"). */
export function SidebarAction({
  icon,
  label,
  shortcutHint,
  keyShortcuts,
  tooltip,
  onClick
}: SidebarActionProps) {
  return (
    <button
      type="button"
      className="sidebar-action"
      title={tooltip ?? label}
      aria-keyshortcuts={keyShortcuts}
      onClick={onClick}
    >
      <Icon name={icon} size={16} className="sidebar-action__icon" />
      <span className="sidebar-action__label">{label}</span>
      {shortcutHint ? (
        <kbd className="sidebar-action__hint" aria-hidden="true">
          {shortcutHint}
        </kbd>
      ) : null}
    </button>
  );
}
