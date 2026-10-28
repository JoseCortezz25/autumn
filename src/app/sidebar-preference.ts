/** Per-device UI convenience: whether the sidebar is collapsed (localStorage). */
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'notacion.sidebar-collapsed';

export function parseSidebarCollapsed(raw: string | null): boolean {
  return raw === 'true';
}

export function serializeSidebarCollapsed(isCollapsed: boolean): string {
  return isCollapsed ? 'true' : 'false';
}

export function readSidebarCollapsed(
  storage: Pick<Storage, 'getItem'> | null
): boolean {
  try {
    return parseSidebarCollapsed(
      storage?.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) ?? null
    );
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(
  storage: Pick<Storage, 'setItem'> | null,
  isCollapsed: boolean
): void {
  try {
    storage?.setItem(
      SIDEBAR_COLLAPSED_STORAGE_KEY,
      serializeSidebarCollapsed(isCollapsed)
    );
  } catch {
    // Storage can be unavailable (private mode, quota); the state stays in memory.
  }
}
