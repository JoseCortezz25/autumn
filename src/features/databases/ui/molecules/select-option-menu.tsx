import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import {
  MAX_OPTION_NAME_CHARS,
  OPTION_COLOR_ORDER
} from '../../model/select-options';
import type { OptionColor, SelectOptionView } from '../../model/select-options';
import { databaseMessages } from '../../messages';

export interface SelectOptionMenuProps {
  /** The option edited (for a not-yet-created option: its name and color). */
  option: SelectOptionView;
  /** Accessible name of the menu. */
  label: string;
  /** Shows the name field; called with the typed text on Enter or blur. */
  onRename?: (text: string) => void;
  onRecolor: (color: OptionColor) => void;
  /** Shows "Delete option". */
  onDelete?: () => void;
  /** Escape was pressed inside the menu. */
  onClose: () => void;
  /** Placement is the parent's (fixed next to a row, or inline in a list). */
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}

/**
 * The menu of one select option: its name, the palette (same colors and order
 * everywhere) and "Delete option". Used by the cell picker and the property's
 * option list.
 */
export function SelectOptionMenu({
  option,
  label,
  onRename,
  onRecolor,
  onDelete,
  onClose,
  className,
  style,
  ref
}: SelectOptionMenuProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className={
        className ? `select-option-menu ${className}` : 'select-option-menu'
      }
      style={style}
      onKeyDown={handleKeyDown}
    >
      {onRename ? (
        <input
          key={option.name}
          type="text"
          className="select-option-menu__name"
          aria-label={databaseMessages.selectPicker.optionName}
          defaultValue={option.name}
          maxLength={MAX_OPTION_NAME_CHARS}
          autoComplete="off"
          spellCheck={false}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onRename(event.currentTarget.value);
            }
          }}
          onBlur={event => onRename(event.currentTarget.value)}
        />
      ) : null}
      <div role="presentation" className="select-option-menu__heading">
        {databaseMessages.selectPicker.colors}
      </div>
      {OPTION_COLOR_ORDER.map(color => (
        <button
          key={color}
          type="button"
          role="menuitemradio"
          aria-checked={option.color === color}
          className="select-option-menu__item"
          onClick={() => onRecolor(color)}
        >
          <span
            className={`select-option-swatch select-option-pill--${color}`}
            aria-hidden="true"
          />
          <span className="select-option-menu__label">
            {databaseMessages.optionColors[color]}
          </span>
          {option.color === color ? <Icon name="check" size={13} /> : null}
        </button>
      ))}
      {onDelete ? (
        <>
          <div role="separator" className="select-option-menu__separator" />
          <button
            type="button"
            role="menuitem"
            className="select-option-menu__item select-option-menu__item--danger"
            onClick={onDelete}
          >
            <Icon name="trash" size={14} />
            <span className="select-option-menu__label">
              {databaseMessages.selectPicker.deleteOption}
            </span>
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Focuses the name field of an open option menu, else its checked color. */
export function focusSelectOptionMenu(
  menu: HTMLElement | null,
  target: 'name' | 'color' = 'name'
): void {
  if (!menu) {
    return;
  }
  const name = menu.querySelector<HTMLElement>('input');
  const color = menu.querySelector<HTMLElement>('[aria-checked="true"]');
  const first = target === 'name' ? (name ?? color) : (color ?? name);
  first?.focus();
}
