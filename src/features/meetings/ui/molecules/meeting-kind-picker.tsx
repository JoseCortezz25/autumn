import { useId } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-kind-picker.css';

export interface MeetingKindPickerOption<TValue extends string> {
  value: TValue;
  label: string;
  /** What the kind records; the option's tooltip and description. */
  hint: string;
  icon: IconName;
}

export interface MeetingKindPickerProps<TValue extends string> {
  legend: string;
  options: ReadonlyArray<MeetingKindPickerOption<TValue>>;
  value: TValue;
  disabled?: boolean;
  onChange: (value: TValue) => void;
}

/**
 * The meeting kind (in person / virtual) as a quiet inline choice: icon and
 * short label per option, the chosen one in page text on a soft wash.
 * Native radios in a labelled radio group: arrow keys move the choice, the
 * group is one tab stop, each hint is the option's description. Pure props.
 */
export function MeetingKindPicker<TValue extends string>({
  legend,
  options,
  value,
  disabled = false,
  onChange
}: MeetingKindPickerProps<TValue>) {
  const name = useId();
  return (
    <div
      className={
        disabled
          ? 'meeting-kind-picker meeting-kind-picker--disabled'
          : 'meeting-kind-picker'
      }
      role="radiogroup"
      aria-label={legend}
    >
      {options.map(option => {
        const isSelected = option.value === value;
        const hintId = `${name}-${option.value}-hint`;
        return (
          <label
            key={option.value}
            title={option.hint}
            className={
              isSelected
                ? 'meeting-kind-picker__option meeting-kind-picker__option--selected'
                : 'meeting-kind-picker__option'
            }
          >
            <input
              type="radio"
              className="meeting-kind-picker__input"
              name={name}
              value={option.value}
              checked={isSelected}
              disabled={disabled}
              aria-describedby={hintId}
              onChange={() => onChange(option.value)}
            />
            <Icon name={option.icon} size={15} />
            <span className="meeting-kind-picker__label">{option.label}</span>
            <span id={hintId} className="meeting-kind-picker__hint">
              {option.hint}
            </span>
          </label>
        );
      })}
    </div>
  );
}
