import { useEffect } from 'react';
import { pendingEdits } from '@/features/notes/model/pending-edits';
import { onWindowCloseRequested } from '@/shared/ipc/window-client';
import type { UnlistenFn } from '@/shared/ipc/client';
import { settleWithin } from './settle-within';

/** Longest a close waits for pending saves before the window goes away. */
export const CLOSE_FLUSH_TIMEOUT_MS = 2000;

/**
 * Saves unsent note edits (including an uncommitted title) when the window is
 * closed, hidden, or the page is torn down. Closing waits for the flush, up
 * to `CLOSE_FLUSH_TIMEOUT_MS`.
 */
export function useFlushPendingEdits(): void {
  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;

    onWindowCloseRequested(() =>
      settleWithin(pendingEdits.flushAll(), CLOSE_FLUSH_TIMEOUT_MS)
    )
      .then(dispose => {
        if (isCancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(() => {
        // Outside Tauri there is no window to intercept; hiding still flushes.
      });

    // Hiding the window (Cmd+H, minimize, switching Spaces) or tearing the
    // page down cannot be delayed, so these start the flush best-effort.
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        void pendingEdits.flushAll();
      }
    }
    function handlePageHide() {
      void pendingEdits.flushAll();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      isCancelled = true;
      unlisten?.();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);
}
