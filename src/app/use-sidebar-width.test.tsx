// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_STORAGE_KEY
} from './sidebar-preference';
import { useSidebarWidth } from './use-sidebar-width';
import type { SidebarWidth } from './use-sidebar-width';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function setWindowWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width
  });
}

describe('useSidebarWidth', () => {
  let host: HTMLDivElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    host?.remove();
    host = null;
    window.localStorage.removeItem(SIDEBAR_WIDTH_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  function mount() {
    let latest: SidebarWidth | null = null;
    function Probe() {
      latest = useSidebarWidth();
      return null;
    }
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<Probe />));
    return {
      current: () => {
        if (!latest) throw new Error('useSidebarWidth did not render');
        return latest;
      }
    };
  }

  it('reads stored width, defers writes while resizing, and resets to default', () => {
    setWindowWidth(1180);
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '340');
    const state = mount();
    expect(state.current().width).toBe(340);

    const setItem = vi.spyOn(window.localStorage, 'setItem');
    act(() => state.current().setResizing(true));
    act(() => state.current().setWidth(380));
    expect(state.current().width).toBe(380);
    expect(state.current().isResizing).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('340');

    act(() => state.current().setResizing(false));
    expect(state.current().isResizing).toBe(false);
    expect(setItem).toHaveBeenCalledWith(SIDEBAR_WIDTH_STORAGE_KEY, '380');
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe('380');

    act(() => state.current().resetWidth());
    expect(state.current().width).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(setItem).toHaveBeenCalledWith(
      SIDEBAR_WIDTH_STORAGE_KEY,
      String(DEFAULT_SIDEBAR_WIDTH)
    );
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)).toBe(
      String(DEFAULT_SIDEBAR_WIDTH)
    );
  });

  it('clamps rendered width on narrow windows without losing the saved preference', () => {
    setWindowWidth(1180);
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, '420');
    const state = mount();
    expect(state.current().width).toBe(420);
    expect(state.current().maxWidth).toBe(480);

    act(() => {
      setWindowWidth(620);
      window.dispatchEvent(new Event('resize'));
    });
    expect(state.current().maxWidth).toBe(248);
    expect(state.current().width).toBe(248);

    act(() => {
      setWindowWidth(1180);
      window.dispatchEvent(new Event('resize'));
    });
    expect(state.current().maxWidth).toBe(480);
    expect(state.current().width).toBe(420);
  });
});
