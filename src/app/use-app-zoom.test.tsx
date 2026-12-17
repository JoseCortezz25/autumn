// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setWebviewZoom } from '@/shared/ipc/window-client';
import { APP_ZOOM_STORAGE_KEY } from './zoom-preference';
import { ZOOM_INDICATOR_MS, useAppZoom } from './use-app-zoom';
import type { AppZoom } from './use-app-zoom';

vi.mock('@/shared/ipc/window-client', () => ({
  setWebviewZoom: vi.fn(() => Promise.resolve())
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('useAppZoom', () => {
  let host: HTMLDivElement;
  let root: Root;
  let latest: AppZoom | null = null;

  function Harness() {
    latest = useAppZoom();
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.documentElement.style.zoom = '';
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
    document.documentElement.style.zoom = '';
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it('zooms in, zooms out, resets, persists, and auto-hides the indicator', () => {
    act(() => root.render(<Harness />));
    expect(latest?.percent).toBe(100);
    expect(latest?.isDefault).toBe(true);
    expect(latest?.isIndicatorVisible).toBe(false);

    act(() => latest?.zoomIn());
    expect(latest?.percent).toBe(110);
    expect(latest?.isDefault).toBe(false);
    expect(latest?.isIndicatorVisible).toBe(true);
    expect(localStorage.getItem(APP_ZOOM_STORAGE_KEY)).toBe('1.1');
    expect(document.documentElement.style.zoom).toBe('1.1');

    act(() => vi.advanceTimersByTime(ZOOM_INDICATOR_MS));
    expect(latest?.isIndicatorVisible).toBe(false);

    act(() => latest?.zoomOut());
    expect(latest?.percent).toBe(100);
    expect(latest?.isIndicatorVisible).toBe(true);
    expect(document.documentElement.style.zoom).toBe('');

    act(() => latest?.zoomIn());
    act(() => latest?.zoomIn());
    expect(latest?.percent).toBe(125);

    act(() => latest?.resetZoom());
    expect(latest?.percent).toBe(100);
    expect(latest?.isDefault).toBe(true);
    expect(latest?.isIndicatorVisible).toBe(true);
  });

  it('pauses indicator auto-hide while hovered or focused', () => {
    act(() => root.render(<Harness />));
    act(() => latest?.zoomIn());
    expect(latest?.isIndicatorVisible).toBe(true);

    act(() => latest?.pauseIndicator());
    act(() => vi.advanceTimersByTime(ZOOM_INDICATOR_MS * 3));
    expect(latest?.isIndicatorVisible).toBe(true);

    act(() => latest?.resumeIndicator());
    act(() => vi.advanceTimersByTime(ZOOM_INDICATOR_MS));
    expect(latest?.isIndicatorVisible).toBe(false);
  });

  it('uses native Tauri webview zoom when running inside Tauri', () => {
    Object.assign(window, { __TAURI_INTERNALS__: {} });
    localStorage.setItem(APP_ZOOM_STORAGE_KEY, '1.25');

    act(() => root.render(<Harness />));
    expect(latest?.percent).toBe(125);
    expect(setWebviewZoom).toHaveBeenCalledWith(1.25);
    expect(document.documentElement.style.zoom).toBe('');

    act(() => latest?.resetZoom());
    expect(setWebviewZoom).toHaveBeenCalledWith(1);
  });
});
