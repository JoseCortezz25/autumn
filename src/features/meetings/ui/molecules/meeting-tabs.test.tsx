// @vitest-environment happy-dom
import { act, useState } from 'react';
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

  it('moves and selects with the arrow keys (wrapping), Home and End', () => {
    type Section = 'agenda' | 'notes' | 'transcript';
    const SECTIONS = [
      { value: 'agenda', label: 'Agenda' },
      { value: 'notes', label: 'Notes' },
      { value: 'transcript', label: 'Transcript' }
    ] as const;
    // Controlled, like the block: each key changes the value it renders.
    function ControlledTabs() {
      const [value, setValue] = useState<Section>('agenda');
      return (
        <MeetingTabs<Section>
          options={SECTIONS}
          value={value}
          ariaLabel="Meeting sections"
          tabIdOf={tab => `tab-${tab}`}
          panelIdOf={tab => `panel-${tab}`}
          onChange={setValue}
        />
      );
    }
    const host = render(<ControlledTabs />);
    const list = host.querySelector('[role="tablist"]');
    function press(key: string): string | null {
      act(() => {
        list?.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true })
        );
      });
      const selected = host.querySelector('[role="tab"][aria-selected="true"]');
      expect(document.activeElement).toBe(selected);
      return selected?.id ?? null;
    }
    // From the first tab, ArrowLeft wraps to the last.
    expect(press('ArrowLeft')).toBe('tab-transcript');
    // From the last tab, ArrowRight wraps to the first.
    expect(press('ArrowRight')).toBe('tab-agenda');
    expect(press('End')).toBe('tab-transcript');
    expect(press('Home')).toBe('tab-agenda');
    expect(press('ArrowRight')).toBe('tab-notes');
    // Any other key leaves the selection alone.
    act(() => {
      list?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true })
      );
    });
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe(
      'tab-notes'
    );
  });

  it('places its underline again when a tab, not only the list, resizes', () => {
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(target: Element) {
          observed.push(target);
        }
        disconnect() {}
      }
    );
    try {
      const { host } = renderTabs('notes');
      const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
      expect(observed).toContain(host.querySelector('[role="tablist"]'));
      for (const tab of tabs) {
        expect(observed).toContain(tab);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('selects a tab on click', () => {
    const { host, onChange } = renderTabs('notes');
    act(() => {
      host.querySelector<HTMLButtonElement>('#tab-transcript')?.click();
    });
    expect(onChange).toHaveBeenCalledWith('transcript');
  });
});
