// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseTextField } from './database-text-field';
import type { DatabaseTextFieldProps } from './database-text-field';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LABEL = 'Page title';

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = '';
});

function render(props: Partial<DatabaseTextFieldProps> = {}) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <DatabaseTextField
        value="Alpha"
        ariaLabel={LABEL}
        onCommit={vi.fn()}
        {...props}
      />
    )
  );
  const input = document.querySelector<HTMLInputElement>(
    `[aria-label="${LABEL}"]`
  );
  if (!input) {
    throw new Error('No field.');
  }
  return input;
}

function typeInto(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  act(() => {
    input.focus();
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(input: HTMLInputElement, key: string) {
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('DatabaseTextField', () => {
  it('commits the typed text on Enter and on blur', () => {
    const onCommit = vi.fn();
    const input = render({ onCommit });
    typeInto(input, 'Beta');
    press(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('Beta');

    typeInto(input, 'Gamma');
    act(() => input.blur());
    expect(onCommit).toHaveBeenLastCalledWith('Gamma');
  });

  it('reverts on Escape without committing', () => {
    const onCommit = vi.fn();
    const input = render({ onCommit });
    typeInto(input, 'Beta');
    press(input, 'Escape');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('Alpha');
  });

  it('reverts a blank draft instead of committing it when asked to', () => {
    const onCommit = vi.fn();
    const input = render({ onCommit, isBlankReverted: true });
    typeInto(input, '   ');
    press(input, 'Enter');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('Alpha');
  });

  it('commits a blank draft by default (clears a cell)', () => {
    const onCommit = vi.fn();
    const input = render({ onCommit });
    typeInto(input, '');
    press(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('');
  });

  it('a double click commits the draft first, then runs onDoubleClick', () => {
    const calls: string[] = [];
    const input = render({
      onCommit: text => calls.push(`commit:${text}`),
      onDoubleClick: () => calls.push('open')
    });
    typeInto(input, 'Beta');
    act(() => {
      input.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(calls).toEqual(['commit:Beta', 'open']);
  });

  it('keeps word selection on the second press only when double click is wired', () => {
    const second = () =>
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        detail: 2
      });

    const wired = render({ onDoubleClick: vi.fn() });
    const wiredPress = second();
    act(() => {
      wired.dispatchEvent(wiredPress);
    });
    expect(wiredPress.defaultPrevented).toBe(true);
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';

    const plain = render();
    const plainPress = second();
    act(() => {
      plain.dispatchEvent(plainPress);
    });
    expect(plainPress.defaultPrevented).toBe(false);
  });
});
