import type { KeyboardEvent } from 'react';
import './meeting-title-field.css';

export interface MeetingTitleFieldProps {
  value: string;
  label: string;
  maxLength: number;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}

/** The meeting's title, edited in place: Enter or blur saves, Escape cancels. */
export function MeetingTitleField({
  value,
  label,
  maxLength,
  onChange,
  onCommit,
  onCancel
}: MeetingTitleFieldProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  }

  return (
    <input
      className="meeting-title-field"
      type="text"
      value={value}
      aria-label={label}
      maxLength={maxLength}
      spellCheck={false}
      onChange={event => onChange(event.target.value)}
      onBlur={onCommit}
      onKeyDown={handleKeyDown}
    />
  );
}
