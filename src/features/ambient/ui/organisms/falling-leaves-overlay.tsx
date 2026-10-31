import { useEffect, useMemo, useRef } from 'react';
import { useCssTokens } from '@/shared/hooks/use-css-tokens';
import { usePrefersReducedMotion } from '@/shared/hooks/use-prefers-reduced-motion';
import { createLeavesRenderer } from '../../canvas/leaves-renderer';
import type { LeafPalette, LeavesRenderer } from '../../canvas/leaves-renderer';
import { LEAF_TONES } from '../../model/falling-leaves';
import './falling-leaves-overlay.css';

const LEAF_TOKENS = {
  muted: '--leaf-muted',
  subtle: '--leaf-subtle',
  accent: '--leaf-accent',
  warm: '--leaf-warm',
  rust: '--leaf-rust',
  font: '--font-mono'
} as const;

export interface FallingLeavesOverlayProps {
  /** Ctrl+L state: on spawns leaves; off lets the falling ones leave the window. */
  isActive: boolean;
}

/**
 * Decorative full-window canvas of falling ASCII leaves above the content.
 * It never takes pointer events or focus and is hidden from assistive tech.
 */
export function FallingLeavesOverlay({ isActive }: FallingLeavesOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<LeavesRenderer | null>(null);
  const tokens = useCssTokens(LEAF_TOKENS);
  const isReducedMotion = usePrefersReducedMotion();
  const palette = useMemo<LeafPalette>(
    () => ({
      tones: {
        [LEAF_TONES.muted]: tokens.muted,
        [LEAF_TONES.subtle]: tokens.subtle,
        [LEAF_TONES.accent]: tokens.accent,
        [LEAF_TONES.warm]: tokens.warm,
        [LEAF_TONES.rust]: tokens.rust
      },
      fontFamily: tokens.font || 'monospace'
    }),
    [tokens]
  );
  const paletteRef = useRef(palette);
  const isActiveRef = useRef(isActive);
  const isReducedRef = useRef(isReducedMotion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const renderer = createLeavesRenderer(canvas);
    if (!renderer) {
      return;
    }
    rendererRef.current = renderer;
    renderer.setPalette(paletteRef.current);
    renderer.setReducedMotion(isReducedRef.current);
    const resize = () =>
      renderer.resize(
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio || 1
      );
    resize();
    renderer.setPaused(document.hidden);
    renderer.setActive(isActiveRef.current);
    const handleVisibility = () => renderer.setPaused(document.hidden);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('resize', resize);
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
    isReducedRef.current = isReducedMotion;
    rendererRef.current?.setReducedMotion(isReducedMotion);
  }, [isReducedMotion]);

  useEffect(() => {
    isActiveRef.current = isActive;
    rendererRef.current?.setActive(isActive);
  }, [isActive]);

  return (
    <canvas
      className="falling-leaves-overlay"
      ref={canvasRef}
      aria-hidden="true"
    />
  );
}
