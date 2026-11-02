export interface DatabaseSelectProps {
  value: string | null;
  options: ReadonlyArray<string>;
  ariaLabel: string;
  emptyLabel: string;
  /** `null` clears the value. */
  onChange: (value: string | null) => void;
}

export function DatabaseSelect({
  value,
  options,
  ariaLabel,
  emptyLabel,
  onChange
}: DatabaseSelectProps) {
  return (
    <select
      className="database-field database-select"
      aria-label={ariaLabel}
      value={value ?? ''}
      onChange={event =>
        onChange(event.target.value === '' ? null : event.target.value)
      }
    >
      <option value="">{emptyLabel}</option>
      {options.map(option => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
