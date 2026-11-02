export interface DatabaseCheckboxProps {
  checked: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
}

export function DatabaseCheckbox({
  checked,
  ariaLabel,
  onChange
}: DatabaseCheckboxProps) {
  return (
    <input
      className="database-checkbox"
      type="checkbox"
      aria-label={ariaLabel}
      checked={checked}
      onChange={event => onChange(event.target.checked)}
    />
  );
}
