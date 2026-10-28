import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { createRippleRenderer } from '../../canvas/ripple-renderer';
import type { RippleRenderer } from '../../canvas/ripple-renderer';
import type { RipplePalette } from '../../model/ripple-palette';
import './ripple-surface.css';

/** Mark content that must not start a ripple when pressed. */
export const RIPPLE_BLOCK_ATTRIBUTE = 'data-ripple-block';

const BLOCKING_TARGETS = `[${RIPPLE_BLOCK_ATTRIBUTE}], button, a, input, textarea, select, [role="gridcell"]`;

export interface RippleSurfaceProps {
  palette: RipplePalette;
  /** `false` under `prefers-reduced-motion: reduce`: no ripples at all. */
  isEnabled: boolean;
  children: ReactNode;
}

/**
 * Full-size surface whose background answers a press with a "water drop":
 * an ASCII ripple drawn on a decorative canvas behind `children`.
 */
export function RippleSurface({
  palette,
  isEnabled,
  children
}: RippleSurfaceProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<RippleRenderer | null>(null);
  const paletteRef = useRef(palette);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) {
      return;
    }
    const renderer = createRippleRenderer(canvas);
    if (!renderer) {
      return;
    }
    rendererRef.current = renderer;
    renderer.setPalette(paletteRef.current);
    const resize = () =>
      renderer.resize(
        root.clientWidth,
        root.clientHeight,
        window.devicePixelRatio || 1
      );
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    const handleVisibility = () => {
      if (document.hidden) {
        renderer.clear();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    paletteRef.current = palette;
    rendererRef.current?.setPalette(palette);
  }, [palette]);

  useEffect(() => {
    if (!isEnabled) {
      rendererRef.current?.clear();
    }
  }, [isEnabled]);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const root = rootRef.current;
    const renderer = rendererRef.current;
    if (!isEnabled || !root || !renderer || event.button !== 0) {
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest(BLOCKING_TARGETS)
    ) {
      return;
    }
    const rect = root.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    if (
      canvasRef.current &&
      canvasRef.current.width !== Math.round(rect.width * ratio)
    ) {
      // The window moved to a display with another pixel ratio.
      renderer.resize(rect.width, rect.height, ratio);
    }
    renderer.spawn(event.clientX - rect.left, event.clientY - rect.top);
  }

  return (
    <div
      className="ripple-surface"
      ref={rootRef}
      onPointerDown={handlePointerDown}
    >
      <canvas
        className="ripple-surface__canvas"
        ref={canvasRef}
        aria-hidden="true"
      />
      <div className="ripple-surface__content">{children}</div>
    </div>
  );
}
