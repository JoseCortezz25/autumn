import type { ReactNode } from 'react';
import './breadcrumb-link.css';

export interface BreadcrumbLinkProps {
  label: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
}

/** A text button for one ancestor in the note breadcrumb. */
export function BreadcrumbLink({
  label,
  onClick,
  disabled = false,
  title,
  ariaLabel
}: BreadcrumbLinkProps) {
  return (
    <button
      type="button"
      className="breadcrumb-link"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
    >
      {label}
    </button>
  );
}
