import './meeting-notes-field.css';

export interface MeetingNotesFieldProps {
  value: string;
  label: string;
  placeholder: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/** The meeting's own notes: plain Markdown text, autosaved by the caller. */
export function MeetingNotesField({
  value,
  label,
  placeholder,
  onChange,
  onBlur
}: MeetingNotesFieldProps) {
  return (
    <textarea
      className="meeting-notes-field"
      value={value}
      aria-label={label}
      placeholder={placeholder}
      rows={6}
      onChange={event => onChange(event.target.value)}
      onBlur={onBlur}
    />
  );
}
