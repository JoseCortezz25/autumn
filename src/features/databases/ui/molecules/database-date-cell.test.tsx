// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseMessages } from '../../messages';
import { DatabaseDateCell } from './database-date-cell';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const messages = databaseMessages.datePicker;
const CELL_LABEL = 'Edit Due';

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 10, 0));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

function render(value: string | null, onCommit = vi.fn()) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <DatabaseDateCell
        value={value}
        ariaLabel={CELL_LABEL}
        locale="en-US"
        onCommit={onCommit}
      />
    )
  );
  return onCommit;
}

function trigger(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    '.database-date-cell'
  );
  if (!button) {
    throw new Error('No date cell.');
  }
  return button;
}

function click(element: Element | null | undefined) {
  if (!element) {
    throw new Error('Nothing to click.');
  }
  act(() => {
    (element as HTMLElement).click();
  });
}

function press(element: Element, key: string) {
  act(() => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function monthLabel(): string {
  return (
    document.querySelector('.database-date-picker__month')?.textContent ?? ''
  );
}

function day(label: string): HTMLButtonElement {
  const match = document.querySelector<HTMLButtonElement>(
    `[role="gridcell"][aria-label="${label}"]`
  );
  if (!match) {
    throw new Error(`No day "${label}".`);
  }
  return match;
}

function buttonByText(text: string): HTMLButtonElement {
  const match = Array.from(
    document.querySelectorAll<HTMLButtonElement>('button')
  ).find(button => button.textContent?.trim() === text);
  if (!match) {
    throw new Error(`No button "${text}".`);
  }
  return match;
}

function byLabel(label: string): HTMLElement {
  const match = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!match) {
    throw new Error(`No element labelled "${label}".`);
  }
  return match;
}

function input(): HTMLInputElement {
  return byLabel(messages.input) as HTMLInputElement;
}

function typeInto(field: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  act(() => {
    setter?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('DatabaseDateCell', () => {
  it('shows the formatted date when closed, and nothing when empty', () => {
    render('2025-08-14');
    expect(trigger().textContent).toBe('Aug 14, 2025');
    expect(trigger().getAttribute('aria-label')).toBe(
      messages.cellValue(CELL_LABEL, 'Aug 14, 2025')
    );
    act(() => root?.unmount());
    root = null;
    render(null);
    expect(trigger().textContent).toBe('');
    expect(trigger().getAttribute('aria-label')).toBe(CELL_LABEL);
  });

  it('opens a dialog on the value month with a Monday-first grid', () => {
    render('2025-08-14');
    click(trigger());
    expect(dialog()).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(monthLabel()).toBe('Aug 2025');
    expect(input().value).toBe('2025-08-14');
    const headers = Array.from(
      document.querySelectorAll('[role="columnheader"]')
    ).map(header => header.textContent);
    expect(headers).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
    const cells = document.querySelectorAll('[role="gridcell"]');
    expect(cells).toHaveLength(42);
    expect(cells[0]?.getAttribute('aria-label')).toBe('Monday, July 28, 2025');
    expect(cells[0]?.classList).toContain('database-calendar-day--outside');
    const selected = day('Thursday, August 14, 2025');
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(selected.tabIndex).toBe(0);
  });

  it('sets the value and closes when a day is clicked', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    click(day('Wednesday, August 20, 2025'));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('2025-08-20');
    expect(dialog()).toBeNull();
  });

  it('navigates months with the previous and next buttons', () => {
    render('2025-08-14');
    click(trigger());
    click(byLabel(messages.nextMonth));
    expect(monthLabel()).toBe('Sep 2025');
    click(byLabel(messages.previousMonth));
    click(byLabel(messages.previousMonth));
    expect(monthLabel()).toBe('Jul 2025');
    for (let step = 0; step < 7; step += 1) {
      click(byLabel(messages.previousMonth));
    }
    expect(monthLabel()).toBe('Dec 2024');
  });

  it('jumps to today with Today and marks it', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    click(buttonByText(messages.today));
    expect(monthLabel()).toBe('Dec 2026');
    const today = day('Tuesday, December 1, 2026');
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(document.activeElement).toBe(today);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('opens an empty cell on the current month', () => {
    render(null);
    click(trigger());
    expect(monthLabel()).toBe('Dec 2026');
    expect(input().value).toBe('');
  });

  it('clears the value with Clear', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    click(buttonByText(messages.clear));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(null);
    expect(dialog()).toBeNull();
  });

  it('closes on Escape without changing the value and refocuses the cell', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    typeInto(input(), '2025-09-01');
    press(input(), 'Escape');
    expect(dialog()).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on a click outside', () => {
    render('2025-08-14');
    click(trigger());
    act(() => {
      document.body.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true })
      );
    });
    expect(dialog()).toBeNull();
  });

  it('reads a typed date on Enter and restores invalid text', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    typeInto(input(), 'not a date');
    press(input(), 'Enter');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input().value).toBe('2025-08-14');
    expect(dialog()).not.toBeNull();

    typeInto(input(), '2025-9-3');
    press(input(), 'Enter');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('2025-09-03');
    expect(dialog()).toBeNull();
  });

  it('moves the focused day with the arrow keys and picks it with Enter', () => {
    const onCommit = render('2025-08-14');
    click(trigger());
    const selected = day('Thursday, August 14, 2025');
    act(() => selected.focus());
    press(selected, 'ArrowRight');
    expect(document.activeElement).toBe(day('Friday, August 15, 2025'));
    press(document.activeElement as Element, 'ArrowDown');
    expect(document.activeElement).toBe(day('Friday, August 22, 2025'));
    press(document.activeElement as Element, 'PageDown');
    expect(monthLabel()).toBe('Sep 2025');
    expect(document.activeElement).toBe(day('Monday, September 22, 2025'));
    press(document.activeElement as Element, 'End');
    expect(document.activeElement).toBe(day('Sunday, September 28, 2025'));
    press(document.activeElement as Element, 'ArrowRight');
    expect(monthLabel()).toBe('Sep 2025');
    press(document.activeElement as Element, 'Enter');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('2025-09-29');
    expect(dialog()).toBeNull();
  });
});
