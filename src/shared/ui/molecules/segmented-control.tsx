import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './segmented-control.css';

export interface SegmentedOption<TValue extends string> {
  value: TValue;
  label: string;
  icon?: IconName;
}

export interface SegmentedControlProps<TValue extends string> {
  options: ReadonlyArray<SegmentedOption<TValue>>;
  value: TValue;
  ariaLabel: string;
  /** Show only icons (labels stay as accessible names and tooltips). */
  isIconOnly?: boolean;
  /** Renders the options inert without unmounting them. */
  isDisabled?: boolean;
  onChange: (value: TValue) => void;
}

export function SegmentedControl<TValue extends string>({
  options,
  value,
  ariaLabel,
  isIconOnly = false,
  isDisabled = false,
  onChange
}: SegmentedControlProps<TValue>) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isDisabled) {
      return;
    }
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const index = options.findIndex(option => option.value === value);
    const next = options[(index + step + options.length) % options.length];
    onChange(next.value);
    const buttons =
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[options.indexOf(next)]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="ui-segmented"
      onKeyDown={handleKeyDown}
    >
      {options.map(option => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={isIconOnly ? option.label : undefined}
            title={isIconOnly ? option.label : undefined}
            tabIndex={isSelected ? 0 : -1}
            className="ui-segmented__option"
            disabled={isDisabled}
            onClick={() => onChange(option.value)}
          >
            {option.icon ? <Icon name={option.icon} size={14} /> : null}
            {isIconOnly ? null : <span>{option.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
