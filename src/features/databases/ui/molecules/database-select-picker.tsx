import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { placeSubmenu } from '@/shared/ui/molecules/menu-placement';
import type { MenuPosition } from '@/shared/ui/molecules/menu-placement';
import { SelectOptionPill } from '../atoms/select-option-pill';
import {
  MAX_OPTION_NAME_CHARS,
  checkOptionName,
  creatableOptionName,
  filterSelectOptions
} from '../../model/select-options';
import type {
  OptionColor,
  OptionNameProblem,
  SelectOptionView
} from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { SelectOptionMenu, focusSelectOptionMenu } from './select-option-menu';
import './database-select-picker.css';

export interface DatabaseSelectPickerProps {
  /** Current value of the cell (`null`: empty). */
  value: string | null;
  options: ReadonlyArray<SelectOptionView>;
  /** Color a created option gets unless one is picked on the "Create" row. */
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
  /** A typed name was refused (empty, duplicate, too long, over the limit). */
  onReject: (problem: OptionNameProblem) => void;
  /** "Edit property" in the footer. */
  onEditProperty: () => void;
}

/** Key of the "Create" row in the menu state (option names are never empty). */
const CREATE_MENU = '';

type PickerRow =
  | { kind: 'option'; option: SelectOptionView }
  | { kind: 'create'; name: string };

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
  onReject,
  onEditProperty
}: DatabaseSelectPickerProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  /**
   * Option whose "⋯" menu is open (follows a rename); `CREATE_MENU` is the
   * color menu of the "Create" row.
   */
  const [menuOptionName, setMenuOptionName] = useState<string | null>(null);
  /** Color picked on the "Create" row before creating. */
  const [createColor, setCreateColor] = useState<OptionColor | null>(null);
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
  const pendingColor = createColor ?? newOptionColor;
  const isCreateMenuOpen =
    menuOptionName === CREATE_MENU && createName !== null;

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

  // The option menu takes focus (its name field, else its color) once it is
  // placed and visible.
  useLayoutEffect(() => {
    if (menuPosition !== null) {
      focusSelectOptionMenu(menuRef.current);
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
      const check = checkOptionName(options, row.name);
      if (!check.ok) {
        onReject(check.problem);
        return;
      }
      setQuery('');
      setCreateColor(null);
      onCreate(check.name, pendingColor);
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

  function commitRename(option: SelectOptionView, text: string) {
    if (text.trim() === option.name) {
      return;
    }
    const check = checkOptionName(options, text, option.name);
    if (!check.ok) {
      onReject(check.problem);
      return;
    }
    setMenuOptionName(check.name);
    onRename(option.name, check.name);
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
          ref={element => {
            if (element) {
              rowRefs.current.set(CREATE_MENU, element);
            } else {
              rowRefs.current.delete(CREATE_MENU);
            }
          }}
          id={rowId(index)}
          role="option"
          aria-selected={isActive}
          aria-label={databaseMessages.selectPicker.createLabel(row.name)}
          className={
            isCreateMenuOpen
              ? `${className} select-picker__row--menu-open`
              : className
          }
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => activate(row)}
        >
          <span className="select-picker__create-label">
            {databaseMessages.selectPicker.create}
          </span>
          <SelectOptionPill name={row.name} color={pendingColor} />
          <IconButton
            icon="more"
            size="sm"
            label={databaseMessages.selectPicker.createColorMenu(row.name)}
            className="select-picker__row-menu"
            aria-haspopup="menu"
            aria-expanded={isCreateMenuOpen}
            onClick={event => {
              event.stopPropagation();
              if (isCreateMenuOpen) {
                closeMenu();
              } else {
                openMenu(CREATE_MENU);
              }
            }}
          />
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

  function menuStyle() {
    return {
      top: menuPosition?.top ?? 0,
      left: menuPosition?.left ?? 0,
      visibility: menuPosition ? ('visible' as const) : ('hidden' as const)
    };
  }

  function renderOptionMenu(option: SelectOptionView) {
    return (
      <SelectOptionMenu
        ref={menuRef}
        option={option}
        label={databaseMessages.selectPicker.optionMenu(option.name)}
        className="select-option-menu--floating"
        style={menuStyle()}
        onRename={text => commitRename(option, text)}
        onRecolor={color => onRecolor(option.name, color)}
        onDelete={() => {
          closeMenu(true);
          onDelete(option.name);
        }}
        onClose={() => closeMenu(true)}
      />
    );
  }

  function renderCreateMenu(name: string) {
    return (
      <SelectOptionMenu
        ref={menuRef}
        option={{ name, color: pendingColor }}
        label={databaseMessages.selectPicker.createColorMenu(name)}
        className="select-option-menu--floating"
        style={menuStyle()}
        onRecolor={color => {
          setCreateColor(color);
          closeMenu(true);
        }}
        onClose={() => closeMenu(true)}
      />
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
      {isCreateMenuOpen && createName !== null
        ? renderCreateMenu(createName)
        : null}
    </div>
  );
}
