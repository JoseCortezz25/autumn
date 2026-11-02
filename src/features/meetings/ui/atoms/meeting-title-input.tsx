import type { KeyboardEvent } from 'react';
import './meeting-title-input.css';

export interface MeetingTitleInputProps {
  label: string;
  initialValue: string;
  maxLength: number;
  /** Fires on blur or Enter with the raw value; the parent trims and validates. */
  onCommit: (value: string) => void;
}

/**
 * Uncontrolled title field. Remount it (`key`) when the stored title changes
 * so the draft resets to the saved value.
 */
export function MeetingTitleInput({
  label,
  initialValue,
  maxLength,
  onCommit
}: MeetingTitleInputProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.currentTarget.blur();
    }
  }

  return (
    <input
      className="meeting-title-input"
      type="text"
      aria-label={label}
      defaultValue={initialValue}
      maxLength={maxLength}
      onBlur={event => onCommit(event.currentTarget.value)}
      onKeyDown={handleKeyDown}
    />
  );
}
