import type { KeyboardEvent, RefObject } from 'react';
import './quick-note-text-area.css';

export interface QuickNoteTextAreaProps {
  value: string;
  placeholder: string;
  /** Accessible name of the field. */
  label: string;
  describedBy?: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onValueChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

/** Borderless text field inside the pill; key handling belongs to the organism. */
export function QuickNoteTextArea({
  value,
  placeholder,
  label,
  describedBy,
  inputRef,
  onValueChange,
  onKeyDown
}: QuickNoteTextAreaProps) {
  return (
    <textarea
      ref={inputRef}
      className="quick-note-text-area"
      rows={1}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      aria-describedby={describedBy}
      spellCheck={false}
      onChange={event => onValueChange(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}
