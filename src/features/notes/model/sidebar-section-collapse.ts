/**
 * Per-device memory of which sidebar sections (Pinned, Recent) are collapsed,
 * in localStorage. Storage can be missing, blocked or full: a read falls back
 * to expanded and a failed write keeps the state in memory.
 */

export const SIDEBAR_SECTION_STORAGE_KEYS = {
  pinned: 'notacion.sidebar.pinned-collapsed',
  recent: 'notacion.sidebar.recent-collapsed'
} as const;

export type SidebarSectionStorageKey =
  (typeof SIDEBAR_SECTION_STORAGE_KEYS)[keyof typeof SIDEBAR_SECTION_STORAGE_KEYS];

export function readSectionCollapsed(
  storage: Pick<Storage, 'getItem'> | null,
  key: SidebarSectionStorageKey
): boolean {
  try {
    return storage?.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export function writeSectionCollapsed(
  storage: Pick<Storage, 'setItem'> | null,
  key: SidebarSectionStorageKey,
  isCollapsed: boolean
): void {
  try {
    storage?.setItem(key, isCollapsed ? 'true' : 'false');
  } catch {
    // Storage can be unavailable (private mode, quota); the state stays in memory.
  }
}
