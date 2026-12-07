// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './segmented-control';
import type {
  SegmentedControlProps,
  SegmentedOption
} from './segmented-control';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Level = 'subtle' | 'balanced' | 'strong';

const OPTIONS: ReadonlyArray<SegmentedOption<Level>> = [
  { value: 'subtle', label: 'Subtle' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'strong', label: 'Strong' }
];

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(overrides: Partial<SegmentedControlProps<Level>> = {}) {
  const props: SegmentedControlProps<Level> = {
    options: OPTIONS,
    value: 'subtle',
    ariaLabel: 'Transparency level',
    onChange: vi.fn(),
    ...overrides
  };
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => {
    currentRoot.render(<SegmentedControl {...props} />);
  });
  const group = host.querySelector<HTMLElement>('[role="radiogroup"]');
  const radios = Array.from(
    host.querySelectorAll<HTMLButtonElement>('[role="radio"]')
  );
  return { props, group, radios };
}

describe('SegmentedControl', () => {
  it('selects options via click and arrow keys when enabled', () => {
    const { props, group, radios } = render();
    expect(radios.map(radio => radio.disabled)).toEqual([false, false, false]);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');

    act(() => radios[1]?.click());
    expect(props.onChange).toHaveBeenCalledWith('balanced');

    act(() => {
      group?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );
    });
    expect(props.onChange).toHaveBeenCalledWith('balanced');
  });

  it('disables all buttons and ignores click and keyboard interactions when isDisabled', () => {
    const { props, group, radios } = render({ isDisabled: true });

    expect(radios).toHaveLength(3);
    expect(radios.every(radio => radio.disabled)).toBe(true);

    act(() => radios[1]?.click());
    act(() => radios[2]?.click());
    act(() => {
      group?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );
    });
    act(() => {
      group?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
      );
    });

    expect(props.onChange).not.toHaveBeenCalled();
  });
});
