// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteMessages } from '../../messages';
import { NoteIconPicker } from './note-icon-picker';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('NoteIconPicker', () => {
  it('filters icons by search query and category, and selects with active color', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <NoteIconPicker
          selectedIcon="book-open"
          selectedColor="blue"
          labels={noteMessages.noteIcon.picker}
          onChange={onChange}
        />
      );
    });

    const search = host.querySelector<HTMLInputElement>(
      '.note-icon-picker__search'
    )!;
    act(() => {
      setInputValue(search, 'startup');
    });

    const rocketButton = host.querySelector<HTMLButtonElement>(
      'button[aria-label="rocket launch"]'
    );
    expect(rocketButton).not.toBeNull();

    act(() => {
      rocketButton!.click();
    });
    expect(onChange).toHaveBeenCalledWith('rocket-launch', 'blue', {
      close: true
    });
  });

  it('switches color live without closing, randomizes, and resets to default', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <NoteIconPicker
          selectedIcon="compass"
          selectedColor="teal"
          labels={noteMessages.noteIcon.picker}
          onChange={onChange}
        />
      );
    });

    const purpleSwatch = host.querySelector<HTMLButtonElement>(
      'button[data-swatch-color="purple"]'
    )!;
    act(() => {
      purpleSwatch.click();
    });
    expect(onChange).toHaveBeenCalledWith('compass', 'purple', {
      close: false
    });

    const techTab = Array.from(
      host.querySelectorAll<HTMLButtonElement>('.note-icon-picker__tab')
    ).find(button => button.textContent === 'Tech')!;
    act(() => {
      techTab.click();
    });
    expect(
      host.querySelector('button[aria-label="terminal window"]')
    ).not.toBeNull();
    expect(host.querySelector('button[aria-label="campfire"]')).toBeNull();

    const randomBtn = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${noteMessages.noteIcon.picker.randomAction}"]`
    )!;
    act(() => {
      randomBtn.click();
    });
    const randomCall = onChange.mock.calls[onChange.mock.calls.length - 1]!;
    expect(typeof randomCall[0]).toBe('string');
    expect(randomCall[0]).not.toBe('compass');
    expect(randomCall[2]).toEqual({ close: false });

    const resetBtn = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${noteMessages.noteIcon.picker.resetAction}"]`
    )!;
    act(() => {
      resetBtn.click();
    });
    expect(onChange).toHaveBeenLastCalledWith(null, null, { close: true });
  });
});
