/** Per-device UI convenience: whether the sidebar is collapsed (localStorage). */
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'autumn.sidebar-collapsed';

/** Per-device UI convenience: preferred sidebar width in CSS px (localStorage). */
export const SIDEBAR_WIDTH_STORAGE_KEY = 'autumn.sidebar-width';

export const DEFAULT_SIDEBAR_WIDTH = 272;
export const MIN_SIDEBAR_WIDTH = 240;
export const MAX_SIDEBAR_WIDTH = 480;

const RAIL_WIDTH = 52;
const MIN_MAIN_WIDTH = 320;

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

/**
 * Widest the sidebar can grow without squeezing the rail (52px) and main
 * area below its readable minimum (320px).
 */
export function maxSidebarWidthForViewport(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return MAX_SIDEBAR_WIDTH;
  }
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(
      MAX_SIDEBAR_WIDTH,
      Math.floor(viewportWidth - RAIL_WIDTH - MIN_MAIN_WIDTH)
    )
  );
}

/** Clamps a sidebar width into `[MIN_SIDEBAR_WIDTH, maxWidth]` rounded to px. */
export function clampSidebarWidth(
  width: number,
  maxWidth = MAX_SIDEBAR_WIDTH
): number {
  const upperBound = Math.max(
    MIN_SIDEBAR_WIDTH,
    Number.isFinite(maxWidth) ? Math.floor(maxWidth) : MAX_SIDEBAR_WIDTH
  );
  if (!Number.isFinite(width)) {
    return Math.min(
      upperBound,
      Math.max(MIN_SIDEBAR_WIDTH, DEFAULT_SIDEBAR_WIDTH)
    );
  }
  return Math.min(upperBound, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)));
}

export function parseSidebarWidth(raw: string | null): number {
  if (raw === null || raw.trim() === '') {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_SIDEBAR_WIDTH;
  }
  return clampSidebarWidth(parsed);
}

export function serializeSidebarWidth(width: number): string {
  return String(clampSidebarWidth(width));
}

export function readSidebarWidth(
  storage: Pick<Storage, 'getItem'> | null
): number {
  try {
    return parseSidebarWidth(
      storage?.getItem(SIDEBAR_WIDTH_STORAGE_KEY) ?? null
    );
  } catch {
    return DEFAULT_SIDEBAR_WIDTH;
  }
}

export function writeSidebarWidth(
  storage: Pick<Storage, 'setItem'> | null,
  width: number
): void {
  try {
    storage?.setItem(SIDEBAR_WIDTH_STORAGE_KEY, serializeSidebarWidth(width));
  } catch {
    // Storage can be unavailable (private mode, quota); the state stays in memory.
  }
}
