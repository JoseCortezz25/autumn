import { getCurrentWindow } from '@tauri-apps/api/window';
import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import type { PopupMode } from '../model/meeting-popup';
import { MEETING_POPUP_VISIBILITY_EVENT } from './meeting.contracts';
import type { MeetingPopupVisibilityPayload } from './meeting.contracts';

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

/**
 * Resizes the floating controls (the calling window) to `mode`; the sizes live
 * in Rust. `trackCount` is the number of track rows the expanded card shows.
 * The first call of a page also tells Rust the window is sized, so Rust may
 * show it from then on.
 */
export function resizeMeetingPopup(
  mode: PopupMode,
  trackCount: number
): Promise<void> {
  return ipcInvoke<void>('resize_meeting_popup', {
    request: { mode, trackCount }
  });
}

/**
 * Fires when Rust shows or hides the floating controls (the calling window).
 * The caller owns the returned `unlisten`.
 */
export function onMeetingPopupVisibilityChanged(
  handler: (payload: MeetingPopupVisibilityPayload) => void
): Promise<UnlistenFn> {
  return ipcListen<MeetingPopupVisibilityPayload>(
    MEETING_POPUP_VISIBILITY_EVENT,
    handler
  );
}
