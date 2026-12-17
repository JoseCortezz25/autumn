// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoomIndicator } from './zoom-indicator';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LABELS = {
  region: 'Zoom controls',
  zoomIn: 'Zoom in (Ctrl++)',
  zoomOut: 'Zoom out (Ctrl+-)',
  resetZoom: 'Reset zoom (Ctrl+0)',
  level: (percent: number) => `${percent}%`
};

describe('ZoomIndicator', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows the percentage and fires zoom callbacks', () => {
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    const onReset = vi.fn();

    act(() =>
      root.render(
        <ZoomIndicator
          percent={125}
          isDefault={false}
          canZoomIn
          canZoomOut
          labels={LABELS}
          onZoomIn={onZoomIn}
          onZoomOut={onZoomOut}
          onReset={onReset}
        />
      )
    );

    const status = host.querySelector('[role="status"]');
    expect(status?.textContent).toBe('125%');

    const buttons = host.querySelectorAll('button');
    expect(buttons).toHaveLength(3);
    act(() => buttons[0].click());
    act(() => buttons[1].click());
    act(() => buttons[2].click());

    expect(onZoomOut).toHaveBeenCalledOnce();
    expect(onReset).toHaveBeenCalledOnce();
    expect(onZoomIn).toHaveBeenCalledOnce();
  });

  it('disables buttons at bounds and at default zoom', () => {
    act(() =>
      root.render(
        <ZoomIndicator
          percent={100}
          isDefault
          canZoomIn={false}
          canZoomOut={false}
          labels={LABELS}
          onZoomIn={vi.fn()}
          onZoomOut={vi.fn()}
          onReset={vi.fn()}
        />
      )
    );

    const [zoomOut, reset, zoomIn] = [...host.querySelectorAll('button')];
    expect(zoomOut.disabled).toBe(true);
    expect(reset.disabled).toBe(true);
    expect(zoomIn.disabled).toBe(true);
  });
});
