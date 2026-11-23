import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './menu-popover.css';

export type MenuEntry =
  | {
      kind: 'item';
      id: string;
      label: string;
      onSelect: () => void;
      isDisabled?: boolean;
      isChecked?: boolean;
      isDanger?: boolean;
      /** CSS color (a token) shown as a swatch before the label. */
      swatch?: string;
    }
  | { kind: 'heading'; id: string; label: string }
  | { kind: 'separator'; id: string }
  /** Arbitrary content inside the menu; `close` dismisses it (focus returns to the anchor). */
  | { kind: 'custom'; id: string; render: (close: () => void) => ReactNode };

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
}

interface MenuPosition {
  top: number;
  left: number;
}

const VIEWPORT_GUTTER = 8;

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
  onOpenChange
}: MenuPopoverProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const isControlled = controlledIsOpen !== undefined;
  const isOpen = isControlled ? controlledIsOpen : internalIsOpen;
  const positionRef = anchorRef ?? triggerRef;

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

  useLayoutEffect(() => {
    if (!isOpen || !positionRef.current || !menuRef.current) {
      return;
    }
    const trigger = positionRef.current.getBoundingClientRect();
    const menu = menuRef.current.getBoundingClientRect();
    const maxLeft = window.innerWidth - menu.width - VIEWPORT_GUTTER;
    const left = Math.max(VIEWPORT_GUTTER, Math.min(trigger.left, maxLeft));
    const below = trigger.bottom + 4;
    const top =
      below + menu.height > window.innerHeight - VIEWPORT_GUTTER
        ? Math.max(VIEWPORT_GUTTER, trigger.top - menu.height - 4)
        : below;
    setPosition({ top, left });
    const firstFocusable =
      role === 'dialog'
        ? menuRef.current.querySelector<HTMLElement>(
            'input, textarea, select, button:not(:disabled)'
          )
        : menuRef.current.querySelector<HTMLButtonElement>(
            '[role^="menuitem"]:not(:disabled)'
          );
    firstFocusable?.focus();
  }, [isOpen, role]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        !menuRef.current?.contains(target) &&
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
    // A picker inside the panel owns these keys while its field has focus.
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    const step =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    event.preventDefault();
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role^="menuitem"]:not(:disabled)'
      )
    );
    if (items.length === 0) {
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (current + step + items.length) % items.length;
    items[nextIndex]?.focus();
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
      {entries.map(entry => {
        if (entry.kind === 'separator') {
          return (
            <div
              key={entry.id}
              role="separator"
              className="ui-menu__separator"
            />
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
            <div
              key={entry.id}
              role="presentation"
              className="ui-menu__heading"
            >
              {entry.label}
            </div>
          );
        }
        const isCheckable = entry.isChecked !== undefined;
        return (
          <button
            key={entry.id}
            type="button"
            role={isCheckable ? 'menuitemradio' : 'menuitem'}
            aria-checked={isCheckable ? entry.isChecked : undefined}
            disabled={entry.isDisabled}
            className={
              entry.isDanger
                ? 'ui-menu__item ui-menu__item--danger'
                : 'ui-menu__item'
            }
            onClick={() => {
              closeMenu(true);
              entry.onSelect();
            }}
          >
            <span className="ui-menu__check">
              {entry.isChecked ? <Icon name="check" size={13} /> : null}
            </span>
            {entry.swatch ? (
              <span
                className="ui-menu__swatch"
                style={{ background: entry.swatch }}
                aria-hidden="true"
              />
            ) : null}
            <span className="ui-menu__label">{entry.label}</span>
          </button>
        );
      })}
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
      {menu ? createPortal(menu, document.body) : null}
    </>
  );
}
