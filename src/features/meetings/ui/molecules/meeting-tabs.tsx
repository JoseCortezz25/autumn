import type { KeyboardEvent } from 'react';
import { MeetingTabButton } from '../atoms/meeting-tab-button';
import './meeting-tabs.css';

export interface MeetingTabsOption<TValue extends string> {
  value: TValue;
  label: string;
}

export interface MeetingTabsProps<TValue extends string> {
  options: ReadonlyArray<MeetingTabsOption<TValue>>;
  value: TValue;
  ariaLabel: string;
  onChange: (value: TValue) => void;
}

/** Text tabs with a roving tab stop; arrows, Home and End move and select. */
export function MeetingTabs<TValue extends string>({
  options,
  value,
  ariaLabel,
  onChange
}: MeetingTabsProps<TValue>) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const count = options.length;
    const index = options.findIndex(option => option.value === value);
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % count;
        break;
      case 'ArrowLeft':
        next = (index - 1 + count) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onChange(options[next].value);
    const tabs =
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[next]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="meeting-tabs"
      onKeyDown={handleKeyDown}
    >
      {options.map(option => {
        const isSelected = option.value === value;
        return (
          <MeetingTabButton
            key={option.value}
            label={option.label}
            isSelected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onSelect={() => onChange(option.value)}
          />
        );
      })}
    </div>
  );
}
