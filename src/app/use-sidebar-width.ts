import { useEffect, useState } from 'react';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  clampSidebarWidth,
  maxSidebarWidthForViewport,
  readSidebarWidth,
  writeSidebarWidth
} from './sidebar-preference';

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function currentMaxWidth(): number {
  return typeof window === 'undefined'
    ? MAX_SIDEBAR_WIDTH
    : maxSidebarWidthForViewport(window.innerWidth);
}

export interface SidebarWidth {
  width: number;
  minWidth: number;
  maxWidth: number;
  isResizing: boolean;
  setWidth: (width: number) => void;
  resetWidth: () => void;
  setResizing: (isResizing: boolean) => void;
}

/**
 * Preferred sidebar width, persisted per device and clamped dynamically to
 * keep the main pane readable if the window narrows.
 */
export function useSidebarWidth(): SidebarWidth {
  const [preferredWidth, setPreferredWidth] = useState(() =>
    readSidebarWidth(safeLocalStorage())
  );
  const [maxWidth, setMaxWidth] = useState(currentMaxWidth);
  const [isResizing, setResizing] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleResize = () => {
      setMaxWidth(currentMaxWidth());
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    if (!isResizing) {
      writeSidebarWidth(safeLocalStorage(), preferredWidth);
    }
  }, [preferredWidth, isResizing]);

  return {
    width: clampSidebarWidth(preferredWidth, maxWidth),
    minWidth: MIN_SIDEBAR_WIDTH,
    maxWidth,
    isResizing,
    setWidth: nextWidth =>
      setPreferredWidth(clampSidebarWidth(nextWidth, maxWidth)),
    resetWidth: () => setPreferredWidth(DEFAULT_SIDEBAR_WIDTH),
    setResizing
  };
}
