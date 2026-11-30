import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

export type DatabaseTextFieldType =
  'text' | 'number' | 'date' | 'url' | 'email' | 'tel';

export interface DatabaseTextFieldProps {
  value: string;
  type?: DatabaseTextFieldType;
  ariaLabel: string;
  maxLength?: number;
  className?: string;
  placeholder?: string;
  /** Called with the typed text when it changed and the field loses focus or Enter is pressed. */
  onCommit: (text: string) => void;
}

/** Text-like input that commits on blur or Enter; Escape reverts. */
export function DatabaseTextField({
  value,
  type = 'text',
  ariaLabel,
  maxLength,
  className,
  placeholder,
  onCommit
}: DatabaseTextFieldProps) {
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  const isCancelledRef = useRef(false);
  if (value !== syncedValue) {
    setSyncedValue(value);
    setDraft(value);
  }

  function handleBlur() {
    if (isCancelledRef.current) {
      isCancelledRef.current = false;
      return;
    }
    if (draft !== value) {
      onCommit(draft);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      isCancelledRef.current = true;
      setDraft(value);
      event.currentTarget.blur();
    }
  }

  return (
    <input
      className={className ? `database-field ${className}` : 'database-field'}
      type={type}
      aria-label={ariaLabel}
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={event => setDraft(event.target.value)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
}
