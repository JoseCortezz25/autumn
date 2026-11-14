import { useId } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './meeting-kind-picker.css';

export interface MeetingKindPickerOption<TValue extends string> {
  value: TValue;
  label: string;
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
 * Two large radio cards (in person / virtual call) chosen before recording.
 * Native radios in a labelled radio group: arrow keys move the choice, Space
 * selects, the group is one tab stop. Pure props.
 */
export function MeetingKindPicker<TValue extends string>({
  legend,
  options,
  value,
  disabled = false,
  onChange
}: MeetingKindPickerProps<TValue>) {
  const name = useId();
  const legendId = `${name}-legend`;
  return (
    <div
      className={
        disabled
          ? 'meeting-kind-picker meeting-kind-picker--disabled'
          : 'meeting-kind-picker'
      }
      role="radiogroup"
      aria-labelledby={legendId}
    >
      <span id={legendId} className="meeting-kind-picker__legend">
        {legend}
      </span>
      <div className="meeting-kind-picker__options">
        {options.map(option => {
          const isSelected = option.value === value;
          return (
            <label
              key={option.value}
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
                onChange={() => onChange(option.value)}
              />
              <span className="meeting-kind-picker__icon">
                <Icon name={option.icon} size={20} />
              </span>
              <span className="meeting-kind-picker__text">
                <span className="meeting-kind-picker__label">
                  {option.label}
                </span>
                <span className="meeting-kind-picker__hint">{option.hint}</span>
              </span>
              <span className="meeting-kind-picker__check" aria-hidden="true" />
            </label>
          );
        })}
      </div>
    </div>
  );
}
