import { useEffect, useRef } from 'react';
import { onNotesChanged } from '../api/note-client';
import type { UnlistenFn } from '@/shared/ipc/client';

/** Subscribers of the in-app "reload notes" request (see `requestNotesReload`). */
const reloadSubscribers = new Set<() => void>();

/**
 * Re-runs every `useNotesChanged` handler, as if another process had changed
 * the database: the note list, groups, titles, backlinks, graph revision and
 * every open note document re-fetch. Open documents keep the usual rule and
 * never replace unsaved local edits. Used by the "Reload notes" command.
 */
export function requestNotesReload(): void {
  for (const subscriber of Array.from(reloadSubscribers)) {
    subscriber();
  }
}

/**
 * Calls `handler` whenever another process committed changes to the database
 * (or the user asked to reload notes). The subscription is created once and
 * cleaned up idempotently, including when the component unmounts before
 * `listen()` resolves.
 */
export function useNotesChanged(handler: () => void): void {
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    let isCancelled = false;
    let unlisten: UnlistenFn | null = null;
    const notify = () => handlerRef.current();
    reloadSubscribers.add(notify);
    onNotesChanged(notify)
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
      reloadSubscribers.delete(notify);
      unlisten?.();
    };
  }, []);
}
