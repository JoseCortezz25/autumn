import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { UnlistenFn } from './client';

/**
 * Runs `beforeClose` when the user closes the main window and closes it once
 * the returned promise settles (resolved or rejected). Tauri keeps the window
 * open while a `close-requested` listener exists and destroys it after the
 * handler returns, so the handler must stay bounded (callers add a timeout).
 *
 * Rejects when not running inside Tauri (e.g. a plain browser preview).
 */
export async function onWindowCloseRequested(
  beforeClose: () => Promise<void>
): Promise<UnlistenFn> {
  return getCurrentWindow().onCloseRequested(async () => {
    try {
      await beforeClose();
    } catch {
      // Never keep the window open because a flush failed.
    }
  });
}

export function minimizeWindow(): Promise<void> {
  return getCurrentWindow().minimize();
}

export function toggleMaximizeWindow(): Promise<void> {
  return getCurrentWindow().toggleMaximize();
}

export function closeWindow(): Promise<void> {
  return getCurrentWindow().close();
}

export async function toggleFullscreenWindow(): Promise<void> {
  const window = getCurrentWindow();
  await window.setFullscreen(!(await window.isFullscreen()));
}

/**
 * Sets the native webview zoom factor (`1` = 100%). Rejects when not running
 * inside Tauri (e.g. a plain browser preview).
 */
export function setWebviewZoom(scaleFactor: number): Promise<void> {
  return getCurrentWebview().setZoom(scaleFactor);
}
