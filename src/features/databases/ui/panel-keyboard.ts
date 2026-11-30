import type { KeyboardEvent } from 'react';

/**
 * Keyboard movement inside a dialog-style popover panel (where Tab closes the
 * popover): ArrowDown / ArrowUp move focus to the next / previous enabled
 * control marked `data-panel-item` inside `event.currentTarget`. Keys with a
 * modifier are left alone (Alt+Arrow reorders a property). Returns whether the
 * key was handled.
 */
export function movePanelFocus(event: KeyboardEvent<HTMLElement>): boolean {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0 || event.altKey || event.metaKey || event.ctrlKey) {
    return false;
  }
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      '[data-panel-item]:not(:disabled)'
    )
  );
  if (items.length === 0) {
    return false;
  }
  event.preventDefault();
  const current = items.findIndex(item => item === document.activeElement);
  const next =
    current === -1
      ? step > 0
        ? 0
        : items.length - 1
      : (current + step + items.length) % items.length;
  items[next]?.focus();
  return true;
}
