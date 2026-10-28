import './save-status-label.css';

export interface SaveStatusLabelProps {
  label: string;
  tone: 'neutral' | 'busy' | 'error';
  title?: string;
}

export function SaveStatusLabel({ label, tone, title }: SaveStatusLabelProps) {
  return (
    <span
      className={`save-status save-status--${tone}`}
      role="status"
      aria-live="polite"
      title={title}
    >
      {label}
    </span>
  );
}
