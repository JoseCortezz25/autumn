import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

export interface DatabaseTitleInputProps {
  ariaLabel: string;
  placeholder: string;
  maxLength?: number;
  /** Enter or blur: the typed text (possibly empty). Called once. */
  onCommit: (text: string) => void;
  /** Escape: nothing is saved. Called once. */
  onCancel: () => void;
}

/**
 * Focused inline input that names a new row. It starts empty, shows the
 * placeholder, and ends exactly once: commit (Enter, blur) or cancel (Escape).
 */
export function DatabaseTitleInput({
  ariaLabel,
  placeholder,
  maxLength,
  onCommit,
  onCancel
}: DatabaseTitleInputProps) {
  const [draft, setDraft] = useState('');
  const isDoneRef = useRef(false);

  function finish(action: () => void) {
    if (isDoneRef.current) {
      return;
    }
    isDoneRef.current = true;
    action();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(() => onCommit(draft));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(onCancel);
    }
  }

  return (
    <input
      className="database-field database-title-input"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      maxLength={maxLength}
      autoFocus
      onChange={event => setDraft(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={() => finish(() => onCommit(draft))}
    />
  );
}
