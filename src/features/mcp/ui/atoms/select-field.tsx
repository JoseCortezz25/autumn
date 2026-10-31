import type { ChangeEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import './select-field.css';

export interface SelectFieldOption<TValue extends string> {
  value: TValue;
  label: string;
}

export interface SelectFieldProps<TValue extends string> {
  id: string;
  options: ReadonlyArray<SelectFieldOption<TValue>>;
  value: TValue;
  onChange: (value: TValue) => void;
}

/**
 * A native `<select>` styled like the app's text inputs (the platform's own
 * menu opens on click, so it feels native on macOS, Windows and Linux).
 * Label it with a `<label htmlFor={id}>` in the parent.
 */
export function SelectField<TValue extends string>({
  id,
  options,
  value,
  onChange
}: SelectFieldProps<TValue>) {
  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = options.find(option => option.value === event.target.value);
    if (next) {
      onChange(next.value);
    }
  }

  return (
    <span className="select-field">
      <select
        id={id}
        className="select-field__control"
        value={value}
        onChange={handleChange}
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} className="select-field__chevron" />
    </span>
  );
}
