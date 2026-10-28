import './toggle-chip.css';

export interface ToggleChipProps {
  label: string;
  /** Tooltip with a longer explanation. */
  hint: string;
  isPressed: boolean;
  onToggle: () => void;
}

/** Small on/off filter button (`aria-pressed`). */
export function ToggleChip({
  label,
  hint,
  isPressed,
  onToggle
}: ToggleChipProps) {
  return (
    <button
      type="button"
      className="graph-toggle-chip"
      aria-pressed={isPressed}
      title={hint}
      onClick={onToggle}
    >
      <span className="graph-toggle-chip__dot" aria-hidden="true" />
      {label}
    </button>
  );
}
