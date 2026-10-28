import { useEffect, useState } from 'react';
import {
  readSidebarCollapsed,
  writeSidebarCollapsed
} from './sidebar-preference';

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export interface SidebarCollapse {
  isCollapsed: boolean;
  toggle: () => void;
  setCollapsed: (isCollapsed: boolean) => void;
}

/** Sidebar visibility, remembered per device. */
export function useSidebarCollapse(): SidebarCollapse {
  const [isCollapsed, setCollapsed] = useState(() =>
    readSidebarCollapsed(safeLocalStorage())
  );

  useEffect(() => {
    writeSidebarCollapsed(safeLocalStorage(), isCollapsed);
  }, [isCollapsed]);

  return {
    isCollapsed,
    toggle: () => setCollapsed(previous => !previous),
    setCollapsed
  };
}
