import type { Ref } from 'react';
import './meeting-tab-button.css';

export interface MeetingTabButtonProps {
  id: string;
  /** Id of the panel this tab shows (`aria-controls`). */
  controls: string;
  label: string;
  isSelected: boolean;
  tabIndex: number;
  onSelect: () => void;
  ref?: Ref<HTMLButtonElement>;
}

/** One text tab: muted when inactive, page text when selected. */
export function MeetingTabButton({
  id,
  controls,
  label,
  isSelected,
  tabIndex,
  onSelect,
  ref
}: MeetingTabButtonProps) {
  return (
    <button
      ref={ref}
      id={id}
      type="button"
      role="tab"
      aria-selected={isSelected}
      aria-controls={controls}
      tabIndex={tabIndex}
      className={
        isSelected
          ? 'meeting-tab-button meeting-tab-button--selected'
          : 'meeting-tab-button'
      }
      onClick={onSelect}
    >
      {label}
    </button>
  );
}
