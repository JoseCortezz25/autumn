export interface DatabaseSelectCheckboxProps {
  isChecked: boolean;
  /** Some but not all rows are selected (the header checkbox). */
  isIndeterminate?: boolean;
  ariaLabel: string;
  /** `isRange`: Shift was held (select every row up to this one). */
  onToggle: (isRange: boolean) => void;
}

/** The row selection checkbox of the table gutter. */
export function DatabaseSelectCheckbox({
  isChecked,
  isIndeterminate = false,
  ariaLabel,
  onToggle
}: DatabaseSelectCheckboxProps) {
  return (
    <input
      ref={element => {
        if (element) {
          element.indeterminate = isIndeterminate;
        }
      }}
      className="database-select-checkbox"
      type="checkbox"
      aria-label={ariaLabel}
      checked={isChecked}
      // The click carries Shift; React's change event for a checkbox does not.
      onClick={event => onToggle(event.shiftKey)}
      onChange={() => undefined}
    />
  );
}
