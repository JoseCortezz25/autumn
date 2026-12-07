import { useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';

export type DatabaseTextFieldType = 'text' | 'number' | 'url' | 'email' | 'tel';

export interface DatabaseTextFieldProps {
  value: string;
  type?: DatabaseTextFieldType;
  ariaLabel: string;
  maxLength?: number;
  className?: string;
  placeholder?: string;
  /**
   * When true, a blank draft is never committed: the field goes back to
   * `value` instead (a row title cannot be cleared).
   */
  isBlankReverted?: boolean;
  /** Called with the typed text when it changed and the field loses focus or Enter is pressed. */
  onCommit: (text: string) => void;
  /**
   * Double click: the field commits its draft first, then this runs. While
   * it is set, a double click does not select a word.
   */
  onDoubleClick?: () => void;
}

/** Text-like input that commits on blur or Enter; Escape reverts. */
export function DatabaseTextField({
  value,
  type = 'text',
  ariaLabel,
  maxLength,
  className,
  placeholder,
  isBlankReverted = false,
  onCommit,
  onDoubleClick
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
    if (isBlankReverted && draft.trim() === '') {
      setDraft(value);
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

  function handleMouseDown(event: MouseEvent<HTMLInputElement>) {
    // The second press of a double click would select a word; the double
    // click opens instead, so keep the caret where it is.
    if (onDoubleClick && event.detail > 1) {
      event.preventDefault();
    }
  }

  function handleDoubleClick(event: MouseEvent<HTMLInputElement>) {
    if (!onDoubleClick) {
      return;
    }
    event.preventDefault();
    event.currentTarget.blur();
    onDoubleClick();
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
      onMouseDown={onDoubleClick ? handleMouseDown : undefined}
      onDoubleClick={onDoubleClick ? handleDoubleClick : undefined}
    />
  );
}
