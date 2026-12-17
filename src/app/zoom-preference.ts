/** Per-device UI convenience: preferred webview zoom factor (localStorage). */
export const APP_ZOOM_STORAGE_KEY = 'autumn.app-zoom';

/** Discrete zoom stops, matching standard desktop / browser zoom levels. */
export const APP_ZOOM_STEPS = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2
] as const;

export const DEFAULT_APP_ZOOM = 1;
export const MIN_APP_ZOOM = APP_ZOOM_STEPS[0];
export const MAX_APP_ZOOM = APP_ZOOM_STEPS[APP_ZOOM_STEPS.length - 1];

const ZOOM_EPSILON = 0.001;

/** Snaps any finite scale factor to the nearest supported zoom step. */
export function clampAppZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return DEFAULT_APP_ZOOM;
  }
  const bounded = Math.min(MAX_APP_ZOOM, Math.max(MIN_APP_ZOOM, zoom));
  let nearest: number = APP_ZOOM_STEPS[0];
  let bestDistance = Math.abs(bounded - nearest);
  for (const step of APP_ZOOM_STEPS) {
    const distance = Math.abs(bounded - step);
    if (distance < bestDistance) {
      nearest = step;
      bestDistance = distance;
    }
  }
  return nearest;
}

/** Next zoom step above `zoom`, or the maximum. */
export function zoomInApp(zoom: number): number {
  const current = clampAppZoom(zoom);
  return (
    APP_ZOOM_STEPS.find(step => step > current + ZOOM_EPSILON) ?? MAX_APP_ZOOM
  );
}

/** Next zoom step below `zoom`, or the minimum. */
export function zoomOutApp(zoom: number): number {
  const current = clampAppZoom(zoom);
  return (
    [...APP_ZOOM_STEPS].reverse().find(step => step < current - ZOOM_EPSILON) ??
    MIN_APP_ZOOM
  );
}

export function canZoomInApp(zoom: number): boolean {
  return clampAppZoom(zoom) < MAX_APP_ZOOM - ZOOM_EPSILON;
}

export function canZoomOutApp(zoom: number): boolean {
  return clampAppZoom(zoom) > MIN_APP_ZOOM + ZOOM_EPSILON;
}

export function isDefaultAppZoom(zoom: number): boolean {
  return Math.abs(clampAppZoom(zoom) - DEFAULT_APP_ZOOM) < ZOOM_EPSILON;
}

/** Zoom factor as a whole percentage, for display (`100`, `125`, …). */
export function appZoomPercent(zoom: number): number {
  return Math.round(clampAppZoom(zoom) * 100);
}

export function parseAppZoom(raw: string | null): number {
  if (raw === null || raw.trim() === '') {
    return DEFAULT_APP_ZOOM;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_APP_ZOOM;
  }
  return clampAppZoom(parsed);
}

export function serializeAppZoom(zoom: number): string {
  return String(clampAppZoom(zoom));
}

export function readAppZoom(storage: Pick<Storage, 'getItem'> | null): number {
  try {
    return parseAppZoom(storage?.getItem(APP_ZOOM_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_APP_ZOOM;
  }
}

export function writeAppZoom(
  storage: Pick<Storage, 'setItem'> | null,
  zoom: number
): void {
  try {
    storage?.setItem(APP_ZOOM_STORAGE_KEY, serializeAppZoom(zoom));
  } catch {
    // Storage can be unavailable (private mode, quota); the state stays in memory.
  }
}
