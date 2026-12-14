// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarResizeHandle } from './sidebar-resize-handle';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('SidebarResizeHandle', () => {
  let host: HTMLDivElement | null = null;
  let root: ReturnType<typeof createRoot> | null = null;

  afterEach(() => {
    if (root) {
      act(() => root?.unmount());
      root = null;
    }
    host?.remove();
    host = null;
  });

  function renderHandle(overrides?: {
    width?: number;
    minWidth?: number;
    maxWidth?: number;
  }) {
    const onWidthChange = vi.fn<(width: number) => void>();
    const onReset = vi.fn<() => void>();
    const onResizingChange = vi.fn<(isResizing: boolean) => void>();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root?.render(
        <SidebarResizeHandle
          label="Resize sidebar"
          width={overrides?.width ?? 272}
          minWidth={overrides?.minWidth ?? 240}
          maxWidth={overrides?.maxWidth ?? 480}
          controls="sidebar-panel"
          onWidthChange={onWidthChange}
          onReset={onReset}
          onResizingChange={onResizingChange}
        />
      )
    );
    const separator = host.querySelector<HTMLElement>('[role="separator"]');
    if (!separator) {
      throw new Error('Separator handle did not render');
    }
    return { separator, onWidthChange, onReset, onResizingChange };
  }

  it('exposes separator semantics and resizes via keyboard and double-click', () => {
    const { separator, onWidthChange, onReset } = renderHandle();
    expect(separator.getAttribute('aria-orientation')).toBe('vertical');
    expect(separator.getAttribute('aria-controls')).toBe('sidebar-panel');
    expect(separator.getAttribute('aria-valuemin')).toBe('240');
    expect(separator.getAttribute('aria-valuemax')).toBe('480');
    expect(separator.getAttribute('aria-valuenow')).toBe('272');

    act(() => {
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
      );
      separator.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          shiftKey: true,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true })
      );
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true })
      );
    });
    expect(onWidthChange.mock.calls).toEqual([
      [284],
      [260],
      [304],
      [240],
      [480]
    ]);

    act(() => {
      separator.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
      separator.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(onReset).toHaveBeenCalledTimes(2);
  });

  it('drags via pointer events, clamps bounds, and cleans up on cancel or lost capture', () => {
    const { separator, onWidthChange, onResizingChange } = renderHandle({
      width: 272,
      minWidth: 240,
      maxWidth: 400
    });
    const setPointerCapture = vi.fn();
    const hasPointerCapture = vi.fn(() => true);
    const releasePointerCapture = vi.fn();
    Object.assign(separator, {
      setPointerCapture,
      hasPointerCapture,
      releasePointerCapture
    });

    // Non-primary clicks are ignored.
    act(() => {
      separator.dispatchEvent(
        new PointerEvent('pointerdown', {
          button: 2,
          clientX: 300,
          pointerId: 1,
          bubbles: true
        })
      );
    });
    expect(onResizingChange).not.toHaveBeenCalled();

    act(() => {
      separator.dispatchEvent(
        new PointerEvent('pointerdown', {
          button: 0,
          clientX: 300,
          pointerId: 1,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: 350,
          pointerId: 1,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: 600,
          pointerId: 1,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: 100,
          pointerId: 1,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })
      );
    });

    expect(setPointerCapture).toHaveBeenCalledWith(1);
    expect(releasePointerCapture).toHaveBeenCalledWith(1);
    expect(onWidthChange.mock.calls).toEqual([[322], [400], [240]]);
    expect(onResizingChange.mock.calls).toEqual([[true], [false]]);

    // Also ends cleanly on lostpointercapture.
    act(() => {
      separator.dispatchEvent(
        new PointerEvent('pointerdown', {
          button: 0,
          clientX: 300,
          pointerId: 2,
          bubbles: true
        })
      );
      separator.dispatchEvent(
        new PointerEvent('lostpointercapture', { pointerId: 2, bubbles: true })
      );
    });
    expect(onResizingChange.mock.calls).toEqual([
      [true],
      [false],
      [true],
      [false]
    ]);
  });
});
