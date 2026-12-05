// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MenuPopover } from './menu-popover';
import type { MenuEntry } from './menu-popover';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function openMenu(entries: MenuEntry[]) {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <MenuPopover triggerLabel="Actions" entries={entries} isOpen />
    );
  });
  return document.querySelector<HTMLElement>('[role="menu"]');
}

function itemNamed(label: string): HTMLButtonElement | undefined {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  ).find(item => item.textContent?.includes(label));
}

describe('MenuPopover disabled items', () => {
  it('keeps a plain disabled item natively disabled and out of the roving', () => {
    const menu = openMenu([
      { kind: 'item', id: 'a', label: 'Copy', onSelect: vi.fn() },
      {
        kind: 'item',
        id: 'b',
        label: 'Delete',
        isDisabled: true,
        onSelect: vi.fn()
      }
    ]);
    const item = itemNamed('Delete');
    expect(item?.disabled).toBe(true);
    expect(item?.hasAttribute('aria-disabled')).toBe(false);
    act(() => itemNamed('Copy')?.focus());
    act(() => {
      menu?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
      );
    });
    expect(document.activeElement?.textContent).toContain('Copy');
  });

  it('explains a disabled item that has a reason, reachable by every user', () => {
    const onSelect = vi.fn();
    const menu = openMenu([
      { kind: 'item', id: 'a', label: 'Copy', onSelect: vi.fn() },
      {
        kind: 'item',
        id: 'b',
        label: 'Delete',
        isDisabled: true,
        disabledReason: 'Stop the recording first.',
        onSelect
      }
    ]);
    const item = itemNamed('Delete');
    // Focusable, announced as unavailable, described by the visible reason.
    expect(item?.disabled).toBe(false);
    expect(item?.getAttribute('aria-disabled')).toBe('true');
    const reasonId = item?.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(reasonId)?.textContent).toBe(
      'Stop the recording first.'
    );
    act(() => itemNamed('Copy')?.focus());
    act(() => {
      menu?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
      );
    });
    expect(document.activeElement).toBe(item);
    act(() => item?.click());
    expect(onSelect).not.toHaveBeenCalled();
    // Still open: choosing it does nothing.
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
});
