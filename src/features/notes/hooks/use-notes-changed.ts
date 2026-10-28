import { useEffect, useRef } from 'react';
import { onNotesChanged } from '../api/note-client';
import type { UnlistenFn } from '@/shared/ipc/client';

/**
 * Calls `handler` whenever another process committed changes to the database.
 * The subscription is created once and cleaned up idempotently, including when
 * the component unmounts before `listen()` resolves.
 */
export function useNotesChanged(handler: () => void): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    onNotesChanged(() => handlerRef.current())
      .then(dispose => {
        if (isCancelled) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(() => {
        // Without the event channel the UI still works; it just won't auto-refresh.
      });
    return () => {
      isCancelled = true;
      unlisten?.();
    };
  }, []);
}
