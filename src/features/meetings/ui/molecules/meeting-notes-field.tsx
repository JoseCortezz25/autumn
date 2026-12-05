import { useLayoutEffect, useRef } from 'react';
import { NOTES_FIELD_FITS, notesFieldFitOf } from './meeting-notes-field-fit';
import './meeting-notes-field.css';

/** The webview sizes the field to its text by itself (CSS `field-sizing`). */
const HAS_CONTENT_SIZING =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('field-sizing', 'content');

/**
 * Measures the field from zero. Its parent keeps its height meanwhile, so
 * the page around it never shrinks for a frame (a scrolled editor would
 * jump). Skipped while the field is not laid out (a collapsed block).
 */
function remeasure(field: HTMLTextAreaElement): void {
  const parent = field.parentElement;
  const heldHeight = parent?.style.minHeight ?? '';
  if (parent !== null) {
    parent.style.minHeight = `${parent.offsetHeight}px`;
  }
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight}px`;
  if (parent !== null) {
    parent.style.minHeight = heldHeight;
  }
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
 * type that grows with its text (CSS `field-sizing` where the webview has
 * it, else measured), so it reads as part of the page. Plain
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

  // Where the webview has no `field-sizing`, the field follows its text
  // here: it grows in place and measures from zero only when it may need
  // fewer lines (see `notesFieldFitOf`).
  const fittedRef = useRef<{ text: string; width: number } | null>(null);
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (HAS_CONTENT_SIZING || field === null || field.clientWidth === 0) {
      return;
    }
    const fitted = fittedRef.current;
    const fit =
      fitted === null
        ? NOTES_FIELD_FITS.remeasure
        : notesFieldFitOf({
            previous: fitted.text,
            next: value,
            hasNewWidth: field.clientWidth !== fitted.width,
            scrollHeight: field.scrollHeight,
            clientHeight: field.clientHeight
          });
    if (fit === NOTES_FIELD_FITS.remeasure) {
      remeasure(field);
    } else if (fit === NOTES_FIELD_FITS.grow) {
      field.style.height = `${field.scrollHeight}px`;
    }
    fittedRef.current = { text: value, width: field.clientWidth };
  }, [value]);

  // A new width rewraps the text, and a field first laid out when its
  // collapsed block opens has never been measured: fit it again then.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (HAS_CONTENT_SIZING || field === null) {
      return;
    }
    const observer = new ResizeObserver(() => {
      const fitted = fittedRef.current;
      if (field.clientWidth === 0 || field.clientWidth === fitted?.width) {
        return;
      }
      remeasure(field);
      fittedRef.current = { text: field.value, width: field.clientWidth };
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);

  return (
    <textarea
      ref={fieldRef}
      className={
        HAS_CONTENT_SIZING
          ? 'meeting-notes-field meeting-notes-field--content-sized'
          : 'meeting-notes-field'
      }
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
