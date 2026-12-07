import { useLayoutEffect, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import {
  MAX_OPTION_NAME_CHARS,
  MAX_SELECT_OPTIONS,
  bulkOptionNames,
  checkOptionName,
  nextOptionColor
} from '../../model/select-options';
import type {
  OptionColor,
  OptionNameProblem,
  SelectOptionView
} from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { SelectOptionMenu, focusSelectOptionMenu } from './select-option-menu';
import './database-select-options-panel.css';

export interface DatabaseSelectOptionsPanelProps {
  columnName: string;
  options: ReadonlyArray<SelectOptionView>;
  onCreate: (name: string, color: OptionColor) => void;
  /** A pasted list: names to append, in order (colors are the caller's). */
  onCreateMany: (names: string[]) => void;
  onRename: (name: string, newName: string) => void;
  onRecolor: (name: string, color: OptionColor) => void;
  onDelete: (name: string) => void;
  /** A typed name was refused (empty, duplicate, too long, over the limit). */
  onReject: (problem: OptionNameProblem) => void;
  /** Part of a pasted list was skipped. */
  onBulkSkipped: () => void;
  onClose: () => void;
}

type MenuState = { name: string; focus: 'name' | 'color' } | null;
type FocusTarget = { name: string } | 'add' | null;

const LIST_SEPARATOR = /[,\n]/;

/**
 * "Edit property" of a select column: its options as a list. Each row has a
 * color swatch (opens the palette), an editable name and a "⋯" menu (name,
 * colors, delete). The field below adds one option with the next rotation
 * color; pasting a comma- or line-separated list into it adds them all.
 */
export function DatabaseSelectOptionsPanel({
  columnName,
  options,
  onCreate,
  onCreateMany,
  onRename,
  onRecolor,
  onDelete,
  onReject,
  onBulkSkipped,
  onClose
}: DatabaseSelectOptionsPanelProps) {
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState<MenuState>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const nameRefs = useRef(new Map<string, HTMLInputElement>());
  const isFull = options.length >= MAX_SELECT_OPTIONS;
  const newColor = nextOptionColor(options.length);
  const menuOption = options.find(option => option.name === menu?.name);

  // Moves focus once its target row exists (after a rename or a delete).
  useLayoutEffect(() => {
    if (focusTarget === null) {
      return;
    }
    if (focusTarget === 'add') {
      addRef.current?.focus();
      setFocusTarget(null);
      return;
    }
    const input = nameRefs.current.get(focusTarget.name);
    if (input) {
      input.focus();
      setFocusTarget(null);
    }
  }, [focusTarget, options]);

  useLayoutEffect(() => {
    if (menu !== null) {
      focusSelectOptionMenu(menuRef.current, menu.focus);
    }
  }, [menu]);

  function toggleMenu(name: string, focus: 'name' | 'color') {
    setMenu(current =>
      current?.name === name && current.focus === focus ? null : { name, focus }
    );
  }

  function closeMenu(name: string) {
    setMenu(null);
    setFocusTarget({ name });
  }

  function rename(option: SelectOptionView, text: string): boolean {
    if (text.trim() === option.name) {
      return true;
    }
    const check = checkOptionName(options, text, option.name);
    if (!check.ok) {
      onReject(check.problem);
      return false;
    }
    if (menu?.name === option.name) {
      setMenu({ ...menu, name: check.name });
    }
    onRename(option.name, check.name);
    return true;
  }

  function remove(option: SelectOptionView) {
    const index = options.findIndex(other => other.name === option.name);
    const neighbor = options[index + 1] ?? options[index - 1];
    setMenu(null);
    setFocusTarget(neighbor ? { name: neighbor.name } : 'add');
    onDelete(option.name);
  }

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = checkOptionName(options, draft);
    if (!check.ok) {
      onReject(check.problem);
      return;
    }
    setDraft('');
    onCreate(check.name, newColor);
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text');
    if (!LIST_SEPARATOR.test(pasted)) {
      return;
    }
    event.preventDefault();
    const { names, hasRefused } = bulkOptionNames(options, draft + pasted);
    setDraft('');
    if (names.length > 0) {
      onCreateMany(names);
    }
    if (hasRefused) {
      onBulkSkipped();
    }
  }

  function handleNameKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    option: SelectOptionView
  ) {
    const input = event.currentTarget;
    if (event.key === 'Enter') {
      event.preventDefault();
      // Blurring commits (see onBlur); focus then follows the row.
      input.blur();
      setFocusTarget({ name: input.value.trim() || option.name });
      return;
    }
    if (event.key === 'Escape' && input.value !== option.name) {
      event.preventDefault();
      event.stopPropagation();
      input.value = option.name;
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }

  function renderRow(option: SelectOptionView) {
    const isMenuOpen = menu?.name === option.name;
    const colorLabel = databaseMessages.optionsPanel.optionColor(
      option.name,
      databaseMessages.optionColors[option.color]
    );
    return (
      <li key={option.name} className="database-options-panel__item">
        <div className="database-options-panel__row">
          <button
            type="button"
            className={`database-options-panel__swatch select-option-swatch select-option-pill--${option.color}`}
            aria-label={colorLabel}
            title={colorLabel}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen && menu?.focus === 'color'}
            data-color={option.color}
            onClick={() => toggleMenu(option.name, 'color')}
          />
          <input
            ref={element => {
              if (element) {
                nameRefs.current.set(option.name, element);
              } else {
                nameRefs.current.delete(option.name);
              }
            }}
            key={option.name}
            type="text"
            className="database-options-panel__name"
            aria-label={databaseMessages.optionsPanel.optionName(option.name)}
            defaultValue={option.name}
            maxLength={MAX_OPTION_NAME_CHARS}
            autoComplete="off"
            spellCheck={false}
            onKeyDown={event => handleNameKeyDown(event, option)}
            onBlur={event => {
              if (!rename(option, event.currentTarget.value)) {
                event.currentTarget.value = option.name;
              }
            }}
          />
          <IconButton
            icon="more"
            size="sm"
            label={databaseMessages.selectPicker.optionMenu(option.name)}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen && menu?.focus === 'name'}
            onClick={() => toggleMenu(option.name, 'name')}
          />
        </div>
        {isMenuOpen && menuOption ? (
          <SelectOptionMenu
            ref={menuRef}
            option={menuOption}
            label={databaseMessages.selectPicker.optionMenu(menuOption.name)}
            className="select-option-menu--inline"
            onRename={text => {
              rename(menuOption, text);
            }}
            onRecolor={color => onRecolor(menuOption.name, color)}
            onDelete={() => remove(menuOption)}
            onClose={() => closeMenu(menuOption.name)}
          />
        ) : null}
      </li>
    );
  }

  return (
    <section
      className="database-options-panel"
      aria-label={databaseMessages.optionsPanel.dialog(columnName)}
      onKeyDown={handlePanelKeyDown}
    >
      <header className="database-options-panel__header">
        <span className="database-options-panel__title">
          {databaseMessages.optionsPanel.dialog(columnName)}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {databaseMessages.optionsPanel.done}
        </Button>
      </header>
      {options.length > 0 ? (
        <ul
          className="database-options-panel__list"
          aria-label={databaseMessages.optionsPanel.listLabel}
        >
          {options.map(renderRow)}
        </ul>
      ) : (
        <p className="database-options-panel__empty">
          {databaseMessages.optionsPanel.empty}
        </p>
      )}
      <form className="database-options-panel__add" onSubmit={handleAdd}>
        <span
          className={`database-options-panel__swatch database-options-panel__swatch--preview select-option-swatch select-option-pill--${newColor}`}
          aria-hidden="true"
        />
        <input
          ref={addRef}
          type="text"
          className="database-options-panel__name"
          aria-label={databaseMessages.optionsPanel.newOptionLabel}
          placeholder={
            isFull
              ? databaseMessages.optionsPanel.limitReached(MAX_SELECT_OPTIONS)
              : databaseMessages.optionsPanel.newOptionPlaceholder
          }
          value={draft}
          maxLength={MAX_OPTION_NAME_CHARS}
          disabled={isFull}
          autoComplete="off"
          spellCheck={false}
          onChange={event => setDraft(event.target.value)}
          onPaste={handlePaste}
        />
        <Button type="submit" variant="ghost" size="sm" disabled={isFull}>
          {databaseMessages.optionsPanel.addOption}
        </Button>
      </form>
    </section>
  );
}
