import './meeting-tab-button.css';

export interface MeetingTabButtonProps {
  label: string;
  isSelected: boolean;
  tabIndex: number;
  onSelect: () => void;
}

/** One text tab: muted when inactive, underlined in the text color when selected. */
export function MeetingTabButton({
  label,
  isSelected,
  tabIndex,
  onSelect
}: MeetingTabButtonProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isSelected}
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
