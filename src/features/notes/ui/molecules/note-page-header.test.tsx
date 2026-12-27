// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteMessages } from '../../messages';
import { NotePageHeader } from './note-page-header';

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

describe('NotePageHeader', () => {
  it('opens the icon picker popover from the header tile and updates the icon', () => {
    const onIconChange = vi.fn();
    const titleRef = createRef<HTMLTextAreaElement>();

    act(() => {
      root.render(
        <NotePageHeader
          noteIcon="rocket-launch"
          noteIconColor="purple"
          iconChangeLabel={noteMessages.noteIcon.changeLabel}
          pickerLabels={noteMessages.noteIcon.picker}
          onIconChange={onIconChange}
          titleRef={titleRef}
          titleProps={{
            'aria-label': 'Note title',
            value: 'Launch plan',
            onChange: () => {}
          }}
        />
      );
    });

    const trigger = host.querySelector<HTMLButtonElement>('.workspace__icon')!;
    expect(trigger.getAttribute('data-note-icon-tile-color')).toBe('purple');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    act(() => {
      trigger.click();
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const compassOption = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="compass"]'
    );
    expect(compassOption).not.toBeNull();

    act(() => {
      compassOption!.click();
    });

    expect(onIconChange).toHaveBeenCalledWith('compass', 'purple');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
