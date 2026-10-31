import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './agent-picker.css';

export interface AgentPickerOption<TValue extends string> {
  value: TValue;
  label: string;
  /** Optional leading icon (decorative). */
  icon?: IconName;
}

export interface AgentPickerProps<TValue extends string> {
  options: ReadonlyArray<AgentPickerOption<TValue>>;
  value: TValue;
  ariaLabel: string;
  /** Builds the ids linking each tab to the shared panel. */
  tabId: (value: TValue) => string;
  panelId: string;
  onChange: (value: TValue) => void;
}

/** Wrapping tab strip (six agents do not fit a segmented control). */
export function AgentPicker<TValue extends string>({
  options,
  value,
  ariaLabel,
  tabId,
  panelId,
  onChange
}: AgentPickerProps<TValue>) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = options.findIndex(option => option.value === value);
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % options.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = options.length - 1;
    }
    if (next < 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onChange(options[next].value);
    document.getElementById(tabId(options[next].value))?.focus();
  }

  return (
    <div
      className="agent-picker"
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      {options.map(option => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            id={tabId(option.value)}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={panelId}
            tabIndex={isSelected ? 0 : -1}
            className="agent-picker__tab"
            onClick={() => onChange(option.value)}
          >
            {option.icon ? <Icon name={option.icon} size={13} /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
