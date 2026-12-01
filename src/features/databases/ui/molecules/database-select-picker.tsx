import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { placeSubmenu } from '@/shared/ui/molecules/menu-placement';
import type { MenuPosition } from '@/shared/ui/molecules/menu-placement';
import { SelectOptionPill } from '../atoms/select-option-pill';
import {
  OPTION_COLOR_ORDER,
  creatableOptionName,
  filterSelectOptions
} from '../../model/select-options';
import type { OptionColor, SelectOptionView } from '../../model/select-options';
import { databaseMessages } from '../../messages';
import './database-select-picker.css';

export interface DatabaseSelectPickerProps {
  /** Current value of the cell (`null`: empty). */
  value: string | null;
  options: ReadonlyArray<SelectOptionView>;
  /** Color a created option gets. */
  newOptionColor: OptionColor;
  /** An option was chosen (the parent closes the picker). */
  onSelect: (name: string) => void;
  /** The value was removed (× on its pill, or Backspace on an empty field). */
  onClear: () => void;
  /** A new option was created from the typed text (and should be selected). */
  onCreate: (name: string, color: OptionColor) => void;
  onRename: (name: string, newName: string) => void;
  onRecolor: (name: string, color: OptionColor) => void;
  onDelete: (name: string) => void;
  /** "Edit property" in the footer. */
  onEditProperty: () => void;
}

type PickerRow =
  | { kind: 'option'; option: SelectOptionView }
  | { kind: 'create'; name: string };

const MAX_OPTION_NAME_CHARS = 80;

/**
 * Notion-like picker of a select cell: a field with the current value as a
 * pill, the options (typing filters them; text that matches none offers
 * "Create"), an "⋯" menu per option (rename, color, delete), and "Edit
 * property" in the footer. Arrow keys move the active row, Enter picks it.
 */
export function DatabaseSelectPicker({
  value,
  options,
  newOptionColor,
  onSelect,
  onClear,
  onCreate,
  onRename,
  onRecolor,
  onDelete,
  onEditProperty
}: DatabaseSelectPickerProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  /** Option whose "⋯" menu is open (follows a rename). */
  const [menuOptionName, setMenuOptionName] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const fieldRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;

  const filtered = filterSelectOptions(options, query);
  const createName = creatableOptionName(options, query);
  const rows: PickerRow[] = filtered.map(option => ({
    kind: 'option',
    option
  }));
  if (createName !== null) {
    rows.push({ kind: 'create', name: createName });
  }
  const activeRowIndex =
    rows.length === 0 ? -1 : Math.min(activeIndex, rows.length - 1);
  const currentOption = options.find(option => option.name === value);
  const menuOption = options.find(option => option.name === menuOptionName);

  useLayoutEffect(() => {
    if (menuOptionName === null || !menuRef.current) {
      return;
    }
    const row = rowRefs.current.get(menuOptionName);
    const panel = rootRef.current?.closest('.ui-menu') ?? rootRef.current;
    if (!row || !panel) {
      return;
    }
    setMenuPosition(
      placeSubmenu(
        row.getBoundingClientRect(),
        panel.getBoundingClientRect(),
        menuRef.current.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight }
      )
    );
  }, [menuOptionName]);

  // The option menu takes focus (its name field) once it is placed and visible.
  useLayoutEffect(() => {
    if (menuPosition !== null) {
      menuRef.current?.querySelector('input')?.focus();
    }
  }, [menuPosition]);

  function rowId(index: number): string {
    return `${baseId}-row-${index}`;
  }

  function openMenu(name: string) {
    setMenuPosition(null);
    setMenuOptionName(name);
  }

  function closeMenu(shouldFocusField = false) {
    setMenuOptionName(null);
    setMenuPosition(null);
    if (shouldFocusField) {
      fieldRef.current?.focus();
    }
  }

  function activate(row: PickerRow | undefined) {
    if (!row) {
      return;
    }
    if (row.kind === 'create') {
      setQuery('');
      onCreate(row.name, newOptionColor);
    } else {
      onSelect(row.option.name);
    }
  }

  function handleFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (rows.length > 0) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = activeRowIndex < 0 ? 0 : activeRowIndex;
        setActiveIndex((from + step + rows.length) % rows.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      activate(rows[activeRowIndex]);
      return;
    }
    if (event.key === 'Backspace' && query === '' && value !== null) {
      event.preventDefault();
      onClear();
      return;
    }
    if (event.key === 'Escape' && menuOptionName !== null) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    }
  }

  function commitRename(option: SelectOptionView, text: string) {
    const newName = text.trim();
    if (newName === '' || newName === option.name) {
      return;
    }
    if (options.some(other => other.name === newName)) {
      return;
    }
    setMenuOptionName(newName);
    onRename(option.name, newName);
  }

  function renderRow(row: PickerRow, index: number) {
    const isActive = index === activeRowIndex;
    const className = isActive
      ? 'select-picker__row select-picker__row--active'
      : 'select-picker__row';
    if (row.kind === 'create') {
      return (
        <div
          key="create"
          id={rowId(index)}
          role="option"
          aria-selected={isActive}
          aria-label={databaseMessages.selectPicker.createLabel(row.name)}
          className={className}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => activate(row)}
        >
          <span className="select-picker__create-label">
            {databaseMessages.selectPicker.create}
          </span>
          <SelectOptionPill name={row.name} color={newOptionColor} />
        </div>
      );
    }
    const { option } = row;
    const isMenuOpen = option.name === menuOptionName;
    return (
      <div
        key={option.name}
        ref={element => {
          if (element) {
            rowRefs.current.set(option.name, element);
          } else {
            rowRefs.current.delete(option.name);
          }
        }}
        id={rowId(index)}
        role="option"
        aria-selected={isActive}
        className={
          isMenuOpen ? `${className} select-picker__row--menu-open` : className
        }
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => activate(row)}
      >
        <SelectOptionPill name={option.name} color={option.color} />
        <IconButton
          icon="more"
          size="sm"
          label={databaseMessages.selectPicker.optionMenu(option.name)}
          className="select-picker__row-menu"
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={event => {
            event.stopPropagation();
            if (isMenuOpen) {
              closeMenu();
            } else {
              openMenu(option.name);
            }
          }}
        />
      </div>
    );
  }

  function renderOptionMenu(option: SelectOptionView) {
    return (
      <div
        ref={menuRef}
        role="menu"
        aria-label={databaseMessages.selectPicker.optionMenu(option.name)}
        className="select-option-menu"
        style={{
          top: menuPosition?.top ?? 0,
          left: menuPosition?.left ?? 0,
          visibility: menuPosition ? 'visible' : 'hidden'
        }}
        onKeyDown={handleMenuKeyDown}
      >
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
              commitRename(option, event.currentTarget.value);
            }
          }}
          onBlur={event => commitRename(option, event.currentTarget.value)}
        />
        <div role="presentation" className="select-option-menu__heading">
          {databaseMessages.selectPicker.colors}
        </div>
        {OPTION_COLOR_ORDER.map(color => {
          const label = databaseMessages.optionColors[color];
          return (
            <button
              key={color}
              type="button"
              role="menuitemradio"
              aria-checked={option.color === color}
              className="select-option-menu__item"
              onClick={() => onRecolor(option.name, color)}
            >
              <span
                className={`select-option-swatch select-option-pill--${color}`}
                aria-hidden="true"
              />
              <span className="select-option-menu__label">{label}</span>
              {option.color === color ? <Icon name="check" size={13} /> : null}
            </button>
          );
        })}
        <div role="separator" className="select-option-menu__separator" />
        <button
          type="button"
          role="menuitem"
          className="select-option-menu__item select-option-menu__item--danger"
          onClick={() => {
            closeMenu(true);
            onDelete(option.name);
          }}
        >
          <Icon name="trash" size={14} />
          <span className="select-option-menu__label">
            {databaseMessages.selectPicker.deleteOption}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="select-picker">
      <div className="select-picker__field">
        {currentOption ? (
          <SelectOptionPill
            name={currentOption.name}
            color={currentOption.color}
            removeLabel={databaseMessages.selectPicker.clear(
              currentOption.name
            )}
            onRemove={onClear}
          />
        ) : null}
        <input
          ref={fieldRef}
          type="text"
          role="combobox"
          className="select-picker__input"
          value={query}
          placeholder={
            currentOption ? '' : databaseMessages.selectPicker.searchPlaceholder
          }
          aria-label={databaseMessages.selectPicker.searchLabel}
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeRowIndex < 0 ? undefined : rowId(activeRowIndex)
          }
          maxLength={MAX_OPTION_NAME_CHARS}
          autoComplete="off"
          spellCheck={false}
          onChange={event => {
            setQuery(event.target.value);
            setActiveIndex(0);
            closeMenu();
          }}
          onKeyDown={handleFieldKeyDown}
        />
      </div>
      <div className="select-picker__hint">
        {databaseMessages.selectPicker.hint}
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={databaseMessages.selectPicker.listLabel}
        className="select-picker__list"
      >
        {rows.map(renderRow)}
      </div>
      <div role="separator" className="select-picker__separator" />
      <button
        type="button"
        className="select-picker__footer-action"
        onClick={onEditProperty}
      >
        <Icon name="sliders" size={14} />
        <span>{databaseMessages.selectPicker.editProperty}</span>
      </button>
      {menuOption ? renderOptionMenu(menuOption) : null}
    </div>
  );
}
