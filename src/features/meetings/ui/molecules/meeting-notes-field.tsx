import { useLayoutEffect, useRef } from 'react';
import './meeting-notes-field.css';

/** Sizes the field to its text; skipped while it is not laid out (hidden). */
function fitToText(field: HTMLTextAreaElement): void {
  if (field.clientWidth === 0) {
    return;
  }
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight}px`;
}

export interface MeetingNotesFieldProps {
  value: string;
  label: string;
  placeholder: string;
  /** Id of the line that tells how the notes are saved (`aria-describedby`). */
  describedBy?: string;
  onFocus?: () => void;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/**
 * The meeting's own notes: a borderless writing area in the note body's
 * type that grows with its text, so it reads as part of the page. Plain
 * Markdown text, autosaved by the caller. Pure props.
 */
export function MeetingNotesField({
  value,
  label,
  placeholder,
  describedBy,
  onFocus,
  onChange,
  onBlur
}: MeetingNotesFieldProps) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  // Grows with the text (one layout read per change; `field-sizing` is not
  // in every webview the app runs in).
  useLayoutEffect(() => {
    if (fieldRef.current !== null) {
      fitToText(fieldRef.current);
    }
  }, [value]);

  // A new width rewraps the text, and a field first laid out when its
  // collapsed block opens has never been measured: fit it again then.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (field === null) {
      return;
    }
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        fitToText(field);
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea
      ref={fieldRef}
      className="meeting-notes-field"
      value={value}
      aria-label={label}
      aria-describedby={describedBy}
      placeholder={placeholder}
      rows={1}
      onFocus={onFocus}
      onChange={event => onChange(event.target.value)}
      onBlur={onBlur}
    />
  );
}
