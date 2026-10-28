import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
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
    }
  | { kind: 'heading'; id: string; label: string }
  | { kind: 'separator'; id: string };

export interface MenuPopoverProps {
  triggerLabel: string;
  triggerIcon?: IconName;
  entries: ReadonlyArray<MenuEntry>;
  /** Extra class for the trigger (e.g. reveal-on-hover styling by the parent). */
  triggerClassName?: string;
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
  entries,
  triggerClassName
}: MenuPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  function closeMenu(shouldRestoreFocus: boolean) {
    setIsOpen(false);
    setPosition(null);
    if (shouldRestoreFocus) {
      triggerRef.current?.focus();
    }
  }

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current || !menuRef.current) {
      return;
    }
    const trigger = triggerRef.current.getBoundingClientRect();
    const menu = menuRef.current.getBoundingClientRect();
    const maxLeft = window.innerWidth - menu.width - VIEWPORT_GUTTER;
    const left = Math.max(VIEWPORT_GUTTER, Math.min(trigger.left, maxLeft));
    const below = trigger.bottom + 4;
    const top =
      below + menu.height > window.innerHeight - VIEWPORT_GUTTER
        ? Math.max(VIEWPORT_GUTTER, trigger.top - menu.height - 4)
        : below;
    setPosition({ top, left });
    menuRef.current
      .querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')
      ?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setIsOpen(false);
        setPosition(null);
      }
    }
    function handleViewportChange() {
      setIsOpen(false);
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
      role="menu"
      aria-label={triggerLabel}
      className="ui-menu"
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
            <span className="ui-menu__label">{entry.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <>
      <IconButton
        ref={triggerRef}
        icon={triggerIcon}
        label={triggerLabel}
        size="sm"
        className={triggerClassName}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={event => {
          event.stopPropagation();
          if (isOpen) {
            closeMenu(false);
          } else {
            setIsOpen(true);
          }
        }}
      />
      {menu ? createPortal(menu, document.body) : null}
    </>
  );
}
