import { getCurrentWindow } from '@tauri-apps/api/window';

/**
 * Starts the native drag of the calling window (the floating controls). The
 * capability grants `core:window:allow-start-dragging` to the popup label only.
 * Best effort: a refused drag leaves the popup where it is.
 */
export async function startMeetingPopupDragging(): Promise<void> {
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // The popup stays put; the next press tries again.
  }
}
