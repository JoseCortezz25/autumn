import { Fragment, useEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './selection-toolbar.css';

/** One choice of a button's menu (a color swatch or an icon action). */
export interface SelectionToolbarMenuOption {
  id: string;
  label: string;
  isActive: boolean;
  /** Swatch tone (`selection-toolbar__swatch--<tone>`); otherwise `icon`. */
  swatch?: string;
  icon?: IconName;
}

/** Choices that replace the toolbar row while the menu is open. */
export interface SelectionToolbarMenu {
  /** Accessible name of the open menu row. */
  label: string;
  /** Label of the button that returns to the main row. */
  backLabel: string;
  options: ReadonlyArray<SelectionToolbarMenuOption>;
}

export interface SelectionToolbarButton {
  id: string;
  label: string;
  /** Formatted shortcut for the tooltip (`⌘B`), or empty. */
  shortcut: string;
  /** `aria-keyshortcuts` value (`Meta+B`), or empty. */
  ariaKeyShortcuts: string;
  icon: IconName;
  isActive: boolean;
  /** With a menu, clicking opens its choices instead of acting directly. */
  menu?: SelectionToolbarMenu;
  /** Swatch tone of a bar under the glyph (the color picked last). */
  accent?: string;
}

export interface SelectionToolbarProps {
  /** Accessible name of the toolbar. */
  label: string;
  /** Button groups, separated visually. */
  groups: ReadonlyArray<ReadonlyArray<SelectionToolbarButton>>;
  tooltip: (label: string, shortcut: string) => string;
  /** A button (or a menu option) was picked, by its id. */
  onAction: (id: string) => void;
  /** Escape inside the toolbar: the caller returns focus to the editor. */
  onEscape: () => void;
  /** Keyboard focus entered (`true`) or left (`false`) the toolbar. */
  onFocusChange: (isFocused: boolean) => void;
}

const STEP_KEYS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

/**
 * Formatting buttons for the current selection. A single tab stop with
 * roving focus (arrows, Home/End); pressed state mirrors the formatting at
 * the selection. Mouse presses never take focus, so the selection survives.
 * A button with a menu swaps the row for its choices (Escape or the back
 * button returns).
 */
export function SelectionToolbar({
  label,
  groups,
  tooltip,
  onAction,
  onEscape,
  onFocusChange
}: SelectionToolbarProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  /** Button to focus after the row changes (keyboard use only). */
  const pendingFocusRef = useRef<number | null>(null);
  const flatButtons = groups.flat();
  const openButton = openMenuId
    ? flatButtons.find(button => button.id === openMenuId && button.menu)
    : undefined;
  const menu = openButton?.menu;

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending === null) {
      return;
    }
    pendingFocusRef.current = null;
    const targets =
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [];
    targets[pending]?.focus();
  }, [openMenuId]);

  function hasFocusInside(): boolean {
    return Boolean(rootRef.current?.contains(document.activeElement));
  }

  function switchRow(nextMenuId: string | null, nextFocus: number) {
    setFocusIndex(nextFocus);
    if (hasFocusInside()) {
      pendingFocusRef.current = nextFocus;
    }
    setOpenMenuId(nextMenuId);
  }

  function openMenu(id: string) {
    // Focus the first choice (index 0 is the back button).
    switchRow(id, 1);
  }

  function closeMenu() {
    const index = flatButtons.findIndex(button => button.id === openMenuId);
    switchRow(null, Math.max(0, index));
  }

  function focusButton(index: number) {
    const targets =
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [];
    const count = targets.length;
    if (count === 0) {
      return;
    }
    const next = ((index % count) + count) % count;
    setFocusIndex(next);
    targets[next]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = STEP_KEYS[event.key];
    if (step) {
      event.preventDefault();
      focusButton(focusIndex + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusButton(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      // Wraps around to the last button of the current row.
      focusButton(-1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (menu) {
        closeMenu();
      } else {
        onEscape();
      }
    }
  }

  function isInside(target: EventTarget | null): boolean {
    return target instanceof Node && Boolean(rootRef.current?.contains(target));
  }

  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    if (!isInside(event.relatedTarget)) {
      onFocusChange(true);
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    // Swapping rows unmounts the focused button; focus stays in the toolbar.
    if (pendingFocusRef.current !== null) {
      return;
    }
    if (!isInside(event.relatedTarget)) {
      onFocusChange(false);
    }
  }

  /** Applies a choice; the caller moves keyboard focus back to the text. */
  function handlePick(id: string) {
    const index = flatButtons.findIndex(button => button.id === openMenuId);
    setFocusIndex(Math.max(0, index));
    setOpenMenuId(null);
    onAction(id);
  }

  function rovingProps(buttonIndex: number) {
    return {
      tabIndex: buttonIndex === focusIndex ? 0 : -1,
      onMouseDown: (event: { preventDefault: () => void }) =>
        event.preventDefault(),
      onFocus: () => setFocusIndex(buttonIndex)
    };
  }

  if (menu) {
    return (
      <div
        ref={rootRef}
        className="selection-toolbar selection-toolbar--menu"
        role="toolbar"
        aria-label={menu.label}
        aria-orientation="horizontal"
        onKeyDown={handleKeyDown}
        onFocus={handleFocus}
        onBlur={handleBlur}
      >
        <button
          type="button"
          className="selection-toolbar__button"
          aria-label={menu.backLabel}
          data-tooltip={menu.backLabel}
          {...rovingProps(0)}
          onClick={closeMenu}
        >
          <Icon name="chevronLeft" size={16} />
        </button>
        <span className="selection-toolbar__separator" aria-hidden="true" />
        {menu.options.map((option, optionIndex) => (
          <button
            key={option.id}
            type="button"
            className="selection-toolbar__button"
            aria-label={option.label}
            aria-pressed={option.isActive}
            data-tooltip={option.label}
            {...rovingProps(optionIndex + 1)}
            onClick={() => handlePick(option.id)}
          >
            {option.swatch ? (
              <span
                className={`selection-toolbar__swatch selection-toolbar__swatch--${option.swatch}`}
                aria-hidden="true"
              />
            ) : (
              <Icon name={option.icon ?? 'close'} size={16} />
            )}
          </button>
        ))}
      </div>
    );
  }

  let index = -1;
  return (
    <div
      ref={rootRef}
      className="selection-toolbar"
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={handleKeyDown}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {groups.map((group, groupIndex) => (
        <Fragment key={group.map(button => button.id).join('-')}>
          {groupIndex > 0 ? (
            <span className="selection-toolbar__separator" aria-hidden="true" />
          ) : null}
          {group.map(button => {
            index += 1;
            const buttonIndex = index;
            const hint = button.shortcut
              ? tooltip(button.label, button.shortcut)
              : button.label;
            return (
              <button
                key={button.id}
                type="button"
                className="selection-toolbar__button"
                aria-label={button.label}
                aria-pressed={button.menu ? undefined : button.isActive}
                aria-expanded={button.menu ? false : undefined}
                data-active={
                  button.menu && button.isActive ? 'true' : undefined
                }
                aria-keyshortcuts={button.ariaKeyShortcuts || undefined}
                data-tooltip={hint}
                {...rovingProps(buttonIndex)}
                onClick={() =>
                  button.menu ? openMenu(button.id) : onAction(button.id)
                }
              >
                <Icon name={button.icon} size={16} />
                {button.accent ? (
                  <span
                    className={`selection-toolbar__accent selection-toolbar__swatch--${button.accent}`}
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
