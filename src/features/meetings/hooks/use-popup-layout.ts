import { useCallback, useEffect, useRef, useState } from 'react';
import { resizeMeetingPopup } from '../api/meeting-window-client';
import {
  POPUP_LAYOUT_EXIT_MS,
  readPopupMode,
  toggledPopupMode,
  writePopupMode
} from '../model/meeting-popup';
import type { PopupMode, PopupModeStorage } from '../model/meeting-popup';

export const POPUP_LAYOUT_PHASES = {
  /** The layout is shown (it plays its entrance when it mounts). */
  idle: 'idle',
  /** The layout plays its exit before the window is resized. */
  leaving: 'leaving'
} as const;

export type PopupLayoutPhase =
  (typeof POPUP_LAYOUT_PHASES)[keyof typeof POPUP_LAYOUT_PHASES];

export interface PopupLayout {
  mode: PopupMode;
  phase: PopupLayoutPhase;
  /** Switches compact and expanded with the exit, resize, entrance sequence. */
  switchMode: () => void;
}

/** Longest wait for the webview to report the new window size. */
const VIEWPORT_WAIT_MS = 150;

function popupStorage(): PopupModeStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}

/** Resolves once the viewport differs from `before`, or after `timeoutMs`. */
function viewportChange(
  before: { width: number; height: number },
  timeoutMs: number
): Promise<void> {
  return new Promise(resolve => {
    if (
      window.innerWidth !== before.width ||
      window.innerHeight !== before.height
    ) {
      resolve();
      return;
    }
    const timer = window.setTimeout(finish, timeoutMs);
    function finish() {
      window.clearTimeout(timer);
      window.removeEventListener('resize', finish);
      resolve();
    }
    window.addEventListener('resize', finish);
  });
}

/**
 * The popup layout (compact or expanded, remembered on this device) and the
 * native window size that fits it. The window is sized for the remembered
 * layout as soon as `canResize` (the page listens to Rust and knows the track
 * count); that first resize also lets Rust show the window, so the first show
 * never jumps between sizes.
 *
 * A switch never shows a clipped or jumping frame: the current layout fades
 * out (transform and opacity only), the window is resized while nothing is
 * drawn, and the next layout fades in once the webview has the new size. That
 * holds both ways: growing resizes before the card appears, shrinking after
 * it is gone. With reduced motion the fades are skipped.
 */
export function usePopupLayout(
  trackCount: number,
  canResize: boolean
): PopupLayout {
  const [mode, setMode] = useState<PopupMode>(() =>
    readPopupMode(popupStorage())
  );
  const [phase, setPhase] = useState<PopupLayoutPhase>(
    POPUP_LAYOUT_PHASES.idle
  );
  // The size the window should have; read by the effect and the switch.
  const modeRef = useRef(mode);
  const trackCountRef = useRef(trackCount);
  const isSwitchingRef = useRef(false);

  useEffect(() => {
    trackCountRef.current = trackCount;
    if (canResize) {
      void resizeMeetingPopup(modeRef.current, trackCount).catch(
        () => undefined
      );
    }
  }, [canResize, trackCount]);

  const switchMode = useCallback(() => {
    if (isSwitchingRef.current) {
      return;
    }
    isSwitchingRef.current = true;
    const next = toggledPopupMode(modeRef.current);
    modeRef.current = next;
    writePopupMode(popupStorage(), next);
    const isAnimated = !prefersReducedMotion();

    async function run() {
      if (isAnimated) {
        setPhase(POPUP_LAYOUT_PHASES.leaving);
        await wait(POPUP_LAYOUT_EXIT_MS);
      }
      const before = { width: window.innerWidth, height: window.innerHeight };
      await resizeMeetingPopup(next, trackCountRef.current).catch(
        () => undefined
      );
      await viewportChange(before, VIEWPORT_WAIT_MS);
      setMode(next);
      setPhase(POPUP_LAYOUT_PHASES.idle);
    }

    void run().finally(() => {
      isSwitchingRef.current = false;
    });
  }, []);

  return { mode, phase, switchMode };
}
