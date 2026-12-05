import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { placeMenu, placeSubmenu } from './menu-placement';
import type { MenuPosition } from './menu-placement';
import './menu-popover.css';

export interface MenuItemEntry {
  kind: 'item';
  id: string;
  label: string;
  onSelect: () => void;
  /**
   * Muted icon before the label, in the column that holds the check of a
   * radio item (a checked item with an icon shows its check at the end).
   */
  icon?: IconName;
  isDisabled?: boolean;
  /**
   * Why a disabled item is unavailable, shown under its label. With a
   * reason the item stays focusable (`aria-disabled`, described by the
   * reason) so keyboard and screen-reader users can read it too; choosing
   * it does nothing.
   */
  disabledReason?: string;
  isChecked?: boolean;
  isDanger?: boolean;
  /** CSS color (a token) shown as a swatch before the label. */
  swatch?: string;
  /** Keyboard shortcut shown at the end of the row (`⌥↑`). */
  shortcut?: string;
  /** The same shortcut for assistive technology (`aria-keyshortcuts`). */
  ariaKeyShortcuts?: string;
  /**
   * A switch (`menuitemcheckbox`): on or off, drawn as a toggle at the end
   * of the row. Omit for an ordinary item.
   */
  isSwitchOn?: boolean;
  /** Choosing it leaves the menu open (a switch flipped in place). */
  keepsOpen?: boolean;
  /** More words the search field matches besides the label. */
  keywords?: ReadonlyArray<string>;
}

/** Any entry but a submenu: what a submenu panel can hold. */
export type MenuLeafEntry =
  | MenuItemEntry
  | { kind: 'heading'; id: string; label: string }
  | { kind: 'separator'; id: string }
  /** Arbitrary content inside the menu; `close` dismisses it (focus returns to the anchor). */
  | { kind: 'custom'; id: string; render: (close: () => void) => ReactNode };

/**
 * A row that opens a second panel beside the menu. It opens on click, Enter,
 * Space or ArrowRight (never on hover); one submenu is open at a time.
 */
export interface MenuSubmenuEntry {
  kind: 'submenu';
  id: string;
  label: string;
  icon?: IconName;
  isDisabled?: boolean;
  entries: ReadonlyArray<MenuLeafEntry>;
}

export type MenuEntry = MenuLeafEntry | MenuSubmenuEntry;

/**
 * A "Search actions…" field at the top of the menu: typing keeps the
 * items and submenu rows whose label (or keywords) contain the text,
 * Enter runs the first one, ArrowDown moves into the list.
 */
export interface MenuSearch {
  placeholder: string;
  /** Accessible name of the field. */
  label: string;
  /** Shown when no item matches. */
  noResults: string;
}

export interface MenuPopoverProps {
  triggerLabel: string;
  triggerIcon?: IconName;
  /** Size of the icon trigger; `md` matches toolbar icon buttons. */
  triggerSize?: 'sm' | 'md';
  entries: ReadonlyArray<MenuEntry>;
  /** Extra class for the trigger (e.g. reveal-on-hover styling by the parent). */
  triggerClassName?: string;
  /** Extra class for the popover panel (e.g. a wider panel for rich content). */
  panelClassName?: string;
  /**
   * `menu` (default) is an action menu with roving focus. `dialog` hosts
   * arbitrary content such as a picker: it keeps the dismiss behaviour and
   * focus return, but drops the menu roles and the arrow-key roving.
   */
  role?: 'menu' | 'dialog';
  /** Renders the icon trigger button. Set to false when the parent opens the menu. */
  showTrigger?: boolean;
  /** Element the menu is positioned under and focus returns to. Defaults to the trigger. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** Controlled open state. Omit to let the trigger manage it. */
  isOpen?: boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** Adds the search field (menu role only). */
  search?: MenuSearch;
}

/**
 * Menu items, plus text fields a `custom` entry marks with `data-menu-field`
 * (an inline name field): those join the arrow-key roving like an item.
 */
const ENABLED_ITEM_SELECTOR =
  '[role^="menuitem"]:not(:disabled), [data-menu-field]:not(:disabled)';

function isTextField(target: EventTarget): boolean {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  );
}

/** Lower-cased, without diacritics, for the search field. */
function searchable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * The entries the search `query` keeps: the items and submenu rows whose
 * label or keywords contain it (headings, separators and custom entries
 * go); every entry for an empty query.
 */
export function filterMenuEntries(
  entries: ReadonlyArray<MenuEntry>,
  query: string
): MenuEntry[] {
  const needle = searchable(query.trim());
  if (needle === '') {
    return [...entries];
  }
  return entries.filter(entry => {
    if (entry.kind !== 'item' && entry.kind !== 'submenu') {
      return false;
    }
    const words = [
      entry.label,
      ...(entry.kind === 'item' ? (entry.keywords ?? []) : [])
    ];
    return words.some(word => searchable(word).includes(needle));
  });
}

function isMenuField(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement && target.dataset.menuField !== undefined
  );
}

/**
 * ArrowUp/ArrowDown/Home/End move focus among the enabled items of the panel
 * that handles the event. Returns whether the key was handled.
 */
function moveItemFocus(event: KeyboardEvent<HTMLDivElement>): boolean {
  // A picker inside the panel owns these keys while its field has focus; a
  // menu field gives up only ArrowUp/ArrowDown (Home/End still edit its text).
  const isRovingField =
    isMenuField(event.target) &&
    (event.key === 'ArrowUp' || event.key === 'ArrowDown');
  if (isTextField(event.target) && !isRovingField) {
    return false;
  }
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0 && event.key !== 'Home' && event.key !== 'End') {
    return false;
  }
  event.preventDefault();
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      ENABLED_ITEM_SELECTOR
    )
  );
  if (items.length === 0) {
    return true;
  }
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const nextIndex =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (current + step + items.length) % items.length;
  items[nextIndex]?.focus();
  return true;
}

/** Icon column of a row: its icon, or the check of a checked radio item. */
function renderLeadingSlot(icon: IconName | undefined, isChecked: boolean) {
  if (icon) {
    return (
      <span className="ui-menu__icon">
        <Icon name={icon} size={15} />
      </span>
    );
  }
  return (
    <span className="ui-menu__check">
      {isChecked ? <Icon name="check" size={13} /> : null}
    </span>
  );
}

/** Accessible action menu anchored to an icon trigger, rendered in a portal. */
export function MenuPopover({
  triggerLabel,
  triggerIcon = 'more',
  triggerSize = 'sm',
  entries,
  triggerClassName,
  panelClassName,
  role = 'menu',
  showTrigger = true,
  anchorRef,
  isOpen: controlledIsOpen,
  onOpenChange,
  search
}: MenuPopoverProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [openSubmenuId, setOpenSubmenuId] = useState<string | null>(null);
  const [submenuPosition, setSubmenuPosition] = useState<MenuPosition | null>(
    null
  );
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  /** Rows that open a submenu, by entry id (placement and focus return). */
  const submenuRowsRef = useRef(new Map<string, HTMLButtonElement>());
  /** The open submenu focuses its first item once placed (keyboard opening). */
  const shouldFocusSubmenuRef = useRef(false);
  /** The menu focuses its first item once placed (it is hidden until then). */
  const shouldFocusMenuRef = useRef(false);
  const menuId = useId();
  const submenuPanelId = `${menuId}-submenu`;
  const isControlled = controlledIsOpen !== undefined;
  const isOpen = isControlled ? controlledIsOpen : internalIsOpen;
  const positionRef = anchorRef ?? triggerRef;

  // However the menu closes (including from the parent), it reopens with
  // every submenu shut.
  if (!isOpen && openSubmenuId !== null) {
    setOpenSubmenuId(null);
    setSubmenuPosition(null);
  }
  // ...and with an empty search field.
  if (!isOpen && query !== '') {
    setQuery('');
  }
  const hasSearch = search !== undefined && role === 'menu';
  const shownEntries = hasSearch ? filterMenuEntries(entries, query) : entries;

  const openSubmenu = isOpen
    ? shownEntries.find(
        (entry): entry is MenuSubmenuEntry =>
          entry.kind === 'submenu' && entry.id === openSubmenuId
      )
    : undefined;

  function setOpen(nextIsOpen: boolean) {
    if (!isControlled) {
      setInternalIsOpen(nextIsOpen);
    }
    onOpenChange?.(nextIsOpen);
  }

  function closeMenu(shouldRestoreFocus: boolean) {
    setOpen(false);
    setPosition(null);
    if (shouldRestoreFocus) {
      positionRef.current?.focus();
    }
  }

  function focusFirstSubmenuItem() {
    submenuRef.current
      ?.querySelector<HTMLButtonElement>(ENABLED_ITEM_SELECTOR)
      ?.focus();
  }

  function showSubmenu(submenuId: string, shouldFocusItem: boolean) {
    if (openSubmenuId === submenuId) {
      if (shouldFocusItem) {
        focusFirstSubmenuItem();
      }
      return;
    }
    shouldFocusSubmenuRef.current = shouldFocusItem;
    setOpenSubmenuId(submenuId);
    setSubmenuPosition(null);
  }

  function closeSubmenu(shouldRestoreFocus: boolean) {
    const row =
      openSubmenuId === null
        ? undefined
        : submenuRowsRef.current.get(openSubmenuId);
    shouldFocusSubmenuRef.current = false;
    setOpenSubmenuId(null);
    setSubmenuPosition(null);
    if (shouldRestoreFocus) {
      row?.focus();
    }
  }

  useLayoutEffect(() => {
    if (!isOpen || !positionRef.current || !menuRef.current) {
      return;
    }
    const menu = menuRef.current.getBoundingClientRect();
    shouldFocusMenuRef.current = true;
    setPosition(
      placeMenu(positionRef.current.getBoundingClientRect(), menu, {
        width: window.innerWidth,
        height: window.innerHeight
      })
    );
  }, [isOpen, role]);

  // Focus moves in once the placed menu is visible: until then it is
  // `visibility: hidden`, and a hidden element cannot take focus.
  useLayoutEffect(() => {
    if (position === null || !shouldFocusMenuRef.current || !menuRef.current) {
      return;
    }
    shouldFocusMenuRef.current = false;
    const firstFocusable =
      role === 'dialog'
        ? menuRef.current.querySelector<HTMLElement>(
            'input, textarea, select, button:not(:disabled)'
          )
        : menuRef.current.querySelector<HTMLButtonElement>(
            ENABLED_ITEM_SELECTOR
          );
    firstFocusable?.focus();
  }, [position, role]);

  // Place the submenu beside its row once it is rendered (still hidden).
  useLayoutEffect(() => {
    if (openSubmenuId === null || !menuRef.current || !submenuRef.current) {
      return;
    }
    const row = submenuRowsRef.current.get(openSubmenuId);
    if (!row) {
      return;
    }
    setSubmenuPosition(
      placeSubmenu(
        row.getBoundingClientRect(),
        menuRef.current.getBoundingClientRect(),
        submenuRef.current.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight }
      )
    );
  }, [openSubmenuId]);

  // Focus moves in only once the placed submenu is visible: a hidden
  // element cannot take focus.
  useLayoutEffect(() => {
    if (submenuPosition === null || !shouldFocusSubmenuRef.current) {
      return;
    }
    shouldFocusSubmenuRef.current = false;
    focusFirstSubmenuItem();
  }, [submenuPosition]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        !menuRef.current?.contains(target) &&
        !submenuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target) &&
        !anchorRef?.current?.contains(target)
      ) {
        setOpen(false);
        setPosition(null);
      }
    }
    function handleViewportChange() {
      setOpen(false);
      setPosition(null);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('blur', handleViewportChange);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('blur', handleViewportChange);
    };
  }, [isOpen]);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
      return;
    }
    if (role === 'dialog') {
      return;
    }
    if (event.key === 'ArrowRight') {
      const submenuId =
        event.target instanceof HTMLElement
          ? event.target.dataset.submenuId
          : undefined;
      if (submenuId !== undefined) {
        event.preventDefault();
        showSubmenu(submenuId, true);
      }
      return;
    }
    // Moving to another row of the main panel shuts the open submenu.
    if (moveItemFocus(event) && openSubmenuId !== null) {
      closeSubmenu(false);
    }
  }

  function handleSubmenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const isBackKey =
      event.key === 'Escape' ||
      (event.key === 'ArrowLeft' && !isTextField(event.target));
    if (isBackKey) {
      event.preventDefault();
      event.stopPropagation();
      closeSubmenu(true);
      return;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
      return;
    }
    moveItemFocus(event);
  }

  function renderItem(entry: MenuItemEntry) {
    const isSwitch = entry.isSwitchOn !== undefined;
    const isCheckable = !isSwitch && entry.isChecked !== undefined;
    const reason =
      entry.isDisabled === true && entry.disabledReason
        ? entry.disabledReason
        : null;
    const reasonId = `${menuId}-${entry.id}-reason`;
    return (
      <button
        key={entry.id}
        type="button"
        role={
          isSwitch
            ? 'menuitemcheckbox'
            : isCheckable
              ? 'menuitemradio'
              : 'menuitem'
        }
        aria-checked={
          isSwitch
            ? entry.isSwitchOn
            : isCheckable
              ? entry.isChecked
              : undefined
        }
        aria-keyshortcuts={entry.ariaKeyShortcuts}
        disabled={reason === null ? entry.isDisabled : undefined}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        className={
          entry.isDanger
            ? 'ui-menu__item ui-menu__item--danger'
            : 'ui-menu__item'
        }
        onClick={() => {
          if (reason !== null) {
            return;
          }
          if (!entry.keepsOpen) {
            closeMenu(true);
          }
          entry.onSelect();
        }}
      >
        {renderLeadingSlot(entry.icon, isCheckable && entry.isChecked === true)}
        {entry.swatch ? (
          <span
            className="ui-menu__swatch"
            style={{ background: entry.swatch }}
            aria-hidden="true"
          />
        ) : null}
        {reason === null ? (
          <span className="ui-menu__label">{entry.label}</span>
        ) : (
          <span className="ui-menu__text">
            <span className="ui-menu__label">{entry.label}</span>
            <span id={reasonId} className="ui-menu__reason">
              {reason}
            </span>
          </span>
        )}
        {entry.shortcut ? (
          <span className="ui-menu__shortcut" aria-hidden="true">
            {entry.shortcut}
          </span>
        ) : null}
        {isSwitch ? (
          <span
            className={
              entry.isSwitchOn
                ? 'ui-menu__switch ui-menu__switch--on'
                : 'ui-menu__switch'
            }
            aria-hidden="true"
          />
        ) : null}
        {isCheckable && entry.icon && entry.isChecked ? (
          <span className="ui-menu__check ui-menu__check--trailing">
            <Icon name="check" size={13} />
          </span>
        ) : null}
      </button>
    );
  }

  /** Enter in the search field runs the first item it kept. */
  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    menuRef.current
      ?.querySelector<HTMLButtonElement>(
        '[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])'
      )
      ?.click();
  }

  function renderSearch(field: MenuSearch) {
    const hasResults = shownEntries.some(
      entry => entry.kind === 'item' || entry.kind === 'submenu'
    );
    return (
      <>
        <div role="presentation" className="ui-menu__search">
          <input
            type="text"
            className="ui-menu__search-field"
            data-menu-field=""
            value={query}
            placeholder={field.placeholder}
            aria-label={field.label}
            autoComplete="off"
            spellCheck={false}
            onChange={event => {
              setQuery(event.target.value);
              if (openSubmenuId !== null) {
                closeSubmenu(false);
              }
            }}
            onKeyDown={handleSearchKeyDown}
          />
        </div>
        {hasResults ? null : (
          <div role="presentation" className="ui-menu__empty">
            {field.noResults}
          </div>
        )}
      </>
    );
  }

  function renderLeafEntry(entry: MenuLeafEntry) {
    if (entry.kind === 'separator') {
      return (
        <div key={entry.id} role="separator" className="ui-menu__separator" />
      );
    }
    if (entry.kind === 'custom') {
      return (
        <div key={entry.id} role="presentation" className="ui-menu__custom">
          {entry.render(() => closeMenu(true))}
        </div>
      );
    }
    if (entry.kind === 'heading') {
      return (
        <div key={entry.id} role="presentation" className="ui-menu__heading">
          {entry.label}
        </div>
      );
    }
    return renderItem(entry);
  }

  function renderSubmenuRow(entry: MenuSubmenuEntry) {
    const isExpanded = entry.id === openSubmenuId;
    return (
      <button
        key={entry.id}
        ref={element => {
          if (element) {
            submenuRowsRef.current.set(entry.id, element);
          } else {
            submenuRowsRef.current.delete(entry.id);
          }
        }}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={isExpanded}
        aria-controls={isExpanded ? submenuPanelId : undefined}
        data-submenu-id={entry.id}
        disabled={entry.isDisabled}
        className="ui-menu__item"
        onClick={event => {
          if (isExpanded) {
            closeSubmenu(false);
          } else {
            // `detail` is 0 for a click made with Enter or Space.
            showSubmenu(entry.id, event.detail === 0);
          }
        }}
      >
        {renderLeadingSlot(entry.icon, false)}
        <span className="ui-menu__label">{entry.label}</span>
        <Icon name="chevronRight" size={13} className="ui-menu__chevron" />
      </button>
    );
  }

  const menu = isOpen ? (
    <div
      ref={menuRef}
      id={menuId}
      role={role === 'dialog' ? 'dialog' : 'menu'}
      aria-label={triggerLabel}
      className={panelClassName ? `ui-menu ${panelClassName}` : 'ui-menu'}
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? 'visible' : 'hidden'
      }}
      onKeyDown={handleMenuKeyDown}
    >
      {hasSearch && search ? renderSearch(search) : null}
      {shownEntries.map(entry =>
        entry.kind === 'submenu'
          ? renderSubmenuRow(entry)
          : renderLeafEntry(entry)
      )}
    </div>
  ) : null;

  // A sibling of the main panel (not inside it), so each panel's arrow keys
  // only rove its own items.
  const submenu = openSubmenu ? (
    <div
      key={openSubmenu.id}
      ref={submenuRef}
      id={submenuPanelId}
      role="menu"
      aria-label={openSubmenu.label}
      className="ui-menu"
      style={{
        top: submenuPosition?.top ?? 0,
        left: submenuPosition?.left ?? 0,
        visibility: submenuPosition ? 'visible' : 'hidden'
      }}
      onKeyDown={handleSubmenuKeyDown}
    >
      {openSubmenu.entries.map(renderLeafEntry)}
    </div>
  ) : null;

  return (
    <>
      {showTrigger ? (
        <IconButton
          ref={triggerRef}
          icon={triggerIcon}
          label={triggerLabel}
          size={triggerSize}
          className={triggerClassName}
          aria-haspopup={role === 'dialog' ? 'dialog' : 'menu'}
          aria-expanded={isOpen}
          aria-controls={isOpen ? menuId : undefined}
          onClick={event => {
            event.stopPropagation();
            if (isOpen) {
              closeMenu(false);
            } else {
              setOpen(true);
            }
          }}
        />
      ) : null}
      {menu
        ? createPortal(
            <>
              {menu}
              {submenu}
            </>,
            document.body
          )
        : null}
    </>
  );
}
