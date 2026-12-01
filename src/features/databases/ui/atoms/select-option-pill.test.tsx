// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SelectOptionPill } from './select-option-pill';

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

function render(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(element));
  return host;
}

describe('SelectOptionPill', () => {
  it('shows the name with a dot, tinted by its color class', () => {
    const host = render(<SelectOptionPill name="Done" color="green" />);
    const pill = host.querySelector('.select-option-pill');
    expect(pill?.classList.contains('select-option-pill--green')).toBe(true);
    expect(pill?.getAttribute('data-color')).toBe('green');
    expect(pill?.querySelector('.select-option-pill__dot')).not.toBeNull();
    expect(pill?.textContent).toBe('Done');
    expect(pill?.querySelector('button')).toBeNull();
  });

  it('offers a labelled × that removes without bubbling the click', () => {
    const onRemove = vi.fn();
    const onOuterClick = vi.fn();
    const host = render(
      <div onClick={onOuterClick}>
        <SelectOptionPill
          name="Todo"
          color="default"
          removeLabel="Remove Todo"
          onRemove={onRemove}
        />
      </div>
    );
    const remove = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Todo"]'
    );
    act(() => remove?.click());
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onOuterClick).not.toHaveBeenCalled();
  });
});
