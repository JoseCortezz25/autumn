import { useEffect, useState } from 'react';
import { browserLocalStorage } from '../model/browser-storage';
import {
  readSectionCollapsed,
  writeSectionCollapsed
} from '../model/sidebar-section-collapse';
import type { SidebarSectionStorageKey } from '../model/sidebar-section-collapse';

export interface SectionCollapse {
  isCollapsed: boolean;
  toggle: () => void;
}

/** Whether a sidebar section (Pinned, Recent) is collapsed, remembered per device. */
export function useSectionCollapse(
  storageKey: SidebarSectionStorageKey
): SectionCollapse {
  const [isCollapsed, setCollapsed] = useState(() =>
    readSectionCollapsed(browserLocalStorage(), storageKey)
  );

  useEffect(() => {
    writeSectionCollapsed(browserLocalStorage(), storageKey, isCollapsed);
  }, [storageKey, isCollapsed]);

  return {
    isCollapsed,
    toggle: () => setCollapsed(previous => !previous)
  };
}
