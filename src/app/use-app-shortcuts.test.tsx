// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { APP_SHORTCUTS, SHORTCUT_IDS } from './app-shortcuts';
import { useAppShortcuts } from './use-app-shortcuts';
import type { AppShortcutHandlers } from './use-app-shortcuts';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

it('lets Vim insert mode receive Ctrl+W instead of closing the tab', () => {
  const close = vi.fn();
  const handlers = Object.fromEntries(
    APP_SHORTCUTS.map(({ id }) => [id, vi.fn()])
  ) as unknown as AppShortcutHandlers;
  handlers[SHORTCUT_IDS.closeTab] = close;
  function Harness({ enabled }: { enabled: boolean }) {
    useAppShortcuts(handlers, { enabled, onAction: vi.fn() });
    return (
      <div className="cm-editor">
        <div className="cm-scroller">
          <div className="cm-content" contentEditable />
        </div>
      </div>
    );
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<Harness enabled />));
  const editor = host.querySelector('.cm-content');
  const event = new KeyboardEvent('keydown', {
    key: 'w',
    ctrlKey: true,
    bubbles: true,
    cancelable: true
  });
  editor?.dispatchEvent(event);
  expect(close).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
  act(() => root.render(<Harness enabled={false} />));
  editor?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'w',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    })
  );
  expect(close).toHaveBeenCalledOnce();
  act(() => root.unmount());
  host.remove();
});
