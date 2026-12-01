import { Icon } from '@/shared/ui/atoms/icon';
import type { OptionColor } from '../../model/select-options';
import './select-option-pill.css';

export interface SelectOptionPillProps {
  name: string;
  color: OptionColor;
  /** Shows a small × that calls this (e.g. clearing the cell value). */
  onRemove?: () => void;
  /** Accessible name of the × button. */
  removeLabel?: string;
}

/** A select option as a rounded, tinted pill with a colored dot. */
export function SelectOptionPill({
  name,
  color,
  onRemove,
  removeLabel
}: SelectOptionPillProps) {
  return (
    <span
      className={`select-option-pill select-option-pill--${color}`}
      data-color={color}
    >
      <span className="select-option-pill__dot" aria-hidden="true" />
      <span className="select-option-pill__name">{name}</span>
      {onRemove ? (
        <button
          type="button"
          className="select-option-pill__remove"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={event => {
            event.stopPropagation();
            onRemove();
          }}
        >
          <Icon name="close" size={10} />
        </button>
      ) : null}
    </span>
  );
}
