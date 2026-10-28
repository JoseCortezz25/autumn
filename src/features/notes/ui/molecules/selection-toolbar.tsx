import { Fragment, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import './selection-toolbar.css';

export interface SelectionToolbarButton {
  id: string;
  label: string;
  /** Formatted shortcut for the tooltip (`⌘B`), or empty. */
  shortcut: string;
  /** `aria-keyshortcuts` value (`Meta+B`), or empty. */
  ariaKeyShortcuts: string;
  icon: IconName;
  isActive: boolean;
}

export interface SelectionToolbarProps {
  /** Accessible name of the toolbar. */
  label: string;
  /** Button groups, separated visually. */
  groups: ReadonlyArray<ReadonlyArray<SelectionToolbarButton>>;
  tooltip: (label: string, shortcut: string) => string;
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
  const buttons = groups.flat();

  function focusButton(index: number) {
    const count = buttons.length;
    const next = ((index % count) + count) % count;
    setFocusIndex(next);
    const targets =
      rootRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [];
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
      focusButton(buttons.length - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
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
    if (!isInside(event.relatedTarget)) {
      onFocusChange(false);
    }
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
                aria-pressed={button.isActive}
                aria-keyshortcuts={button.ariaKeyShortcuts || undefined}
                data-tooltip={hint}
                tabIndex={buttonIndex === focusIndex ? 0 : -1}
                onMouseDown={event => event.preventDefault()}
                onFocus={() => setFocusIndex(buttonIndex)}
                onClick={() => onAction(button.id)}
              >
                <Icon name={button.icon} size={16} />
              </button>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
