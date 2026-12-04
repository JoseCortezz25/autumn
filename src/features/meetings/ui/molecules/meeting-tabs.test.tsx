// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeetingTabs } from './meeting-tabs';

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

const OPTIONS = [
  { value: 'notes', label: 'Notes' },
  { value: 'transcript', label: 'Transcript' }
] as const;

function renderTabs(value: 'notes' | 'transcript', onChange = vi.fn()) {
  const host = render(
    <MeetingTabs<'notes' | 'transcript'>
      options={OPTIONS}
      value={value}
      ariaLabel="Meeting sections"
      tabIdOf={tab => `tab-${tab}`}
      panelIdOf={tab => `panel-${tab}`}
      onChange={onChange}
    />
  );
  return { host, onChange };
}

describe('MeetingTabs', () => {
  it('is a labelled tablist whose tabs name their panels', () => {
    const { host } = renderTabs('transcript');
    const list = host.querySelector('[role="tablist"]');
    expect(list?.getAttribute('aria-label')).toBe('Meeting sections');
    const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
    expect(tabs.map(tab => tab.id)).toEqual(['tab-notes', 'tab-transcript']);
    expect(tabs.map(tab => tab.getAttribute('aria-controls'))).toEqual([
      'panel-notes',
      'panel-transcript'
    ]);
    expect(tabs.map(tab => tab.getAttribute('aria-selected'))).toEqual([
      'false',
      'true'
    ]);
    // One tab stop: the selected tab.
    expect(tabs.map(tab => tab.getAttribute('tabindex'))).toEqual(['-1', '0']);
  });

  it('moves and selects with the arrow keys, Home and End', () => {
    const { host, onChange } = renderTabs('notes');
    const list = host.querySelector('[role="tablist"]');
    act(() => {
      list?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );
    });
    expect(onChange).toHaveBeenLastCalledWith('transcript');
    expect(document.activeElement?.id).toBe('tab-transcript');
    act(() => {
      list?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true })
      );
    });
    expect(onChange).toHaveBeenLastCalledWith('transcript');
    act(() => {
      list?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
      );
    });
    // Wraps from the first tab to the last.
    expect(onChange).toHaveBeenLastCalledWith('transcript');
  });

  it('selects a tab on click', () => {
    const { host, onChange } = renderTabs('notes');
    act(() => {
      host.querySelector<HTMLButtonElement>('#tab-transcript')?.click();
    });
    expect(onChange).toHaveBeenCalledWith('transcript');
  });
});
