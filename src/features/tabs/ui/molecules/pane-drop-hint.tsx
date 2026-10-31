import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './pane-drop-hint.css';

export interface PaneDropHintProps {
  label: string;
  icon: IconName;
}

/**
 * The translucent highlight of the area a dragged note would open in, with a
 * short label. Decorative (pointer events pass through); the parent sizes and
 * positions it over the target pane or half.
 */
export function PaneDropHint({ label, icon }: PaneDropHintProps) {
  return (
    <div className="pane-drop-hint" aria-hidden="true">
      <span className="pane-drop-hint__label">
        <Icon name={icon} size={14} />
        {label}
      </span>
    </div>
  );
}
