import { useCallback, useEffect, useRef, useState } from 'react';
import { setWebviewZoom } from '@/shared/ipc/window-client';
import {
  DEFAULT_APP_ZOOM,
  appZoomPercent,
  canZoomInApp,
  canZoomOutApp,
  isDefaultAppZoom,
  readAppZoom,
  writeAppZoom,
  zoomInApp,
  zoomOutApp
} from './zoom-preference';

/** How long the transient zoom HUD stays visible after a zoom action. */
export const ZOOM_INDICATOR_MS = 2000;

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface AppZoom {
  zoom: number;
  percent: number;
  isDefault: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  isIndicatorVisible: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  pauseIndicator: () => void;
  resumeIndicator: () => void;
}

/**
 * App-wide zoom level persisted per device, applied through Tauri's native
 * webview zoom (with a CSS fallback in plain browser previews) and paired with
 * a transient HUD indicator that stays open while hovered or focused.
 */
export function useAppZoom(): AppZoom {
  const [zoom, setZoom] = useState(() => readAppZoom(safeLocalStorage()));
  const [isIndicatorVisible, setIndicatorVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (isPausedRef.current) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setIndicatorVisible(false);
    }, ZOOM_INDICATOR_MS);
  }, [clearHideTimer]);

  const revealIndicator = useCallback(() => {
    setIndicatorVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const pauseIndicator = useCallback(() => {
    isPausedRef.current = true;
    clearHideTimer();
  }, [clearHideTimer]);

  const resumeIndicator = useCallback(() => {
    isPausedRef.current = false;
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  useEffect(() => {
    writeAppZoom(safeLocalStorage(), zoom);
    if (isTauriRuntime()) {
      void setWebviewZoom(zoom).catch(() => undefined);
    } else if (typeof document !== 'undefined') {
      document.documentElement.style.zoom = isDefaultAppZoom(zoom)
        ? ''
        : String(zoom);
    }
  }, [zoom]);

  const zoomIn = useCallback(() => {
    setZoom(zoomInApp);
    revealIndicator();
  }, [revealIndicator]);

  const zoomOut = useCallback(() => {
    setZoom(zoomOutApp);
    revealIndicator();
  }, [revealIndicator]);

  const resetZoom = useCallback(() => {
    setZoom(DEFAULT_APP_ZOOM);
    revealIndicator();
  }, [revealIndicator]);

  return {
    zoom,
    percent: appZoomPercent(zoom),
    isDefault: isDefaultAppZoom(zoom),
    canZoomIn: canZoomInApp(zoom),
    canZoomOut: canZoomOutApp(zoom),
    isIndicatorVisible,
    zoomIn,
    zoomOut,
    resetZoom,
    pauseIndicator,
    resumeIndicator
  };
}
