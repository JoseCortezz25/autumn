import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import './empty-state.css';

export interface EmptyStateProps {
  title: string;
  description: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  title,
  description,
  hint,
  actionLabel,
  onAction
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name="note" size={28} />
      </span>
      <h2 className="empty-state__title">{title}</h2>
      <p className="empty-state__description">{description}</p>
      {actionLabel && onAction ? (
        <Button variant="primary" icon="plus" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
      {hint ? <p className="empty-state__hint">{hint}</p> : null}
    </div>
  );
}
