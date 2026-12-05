/**
 * Tracks edits (notes, meeting titles and meeting notes) that are not in
 * SQLite yet so the window can flush them before it closes or is hidden (an
 * edit typed less than one autosave delay before closing would otherwise be
 * lost).
 *
 * - An open editor registers a flusher: commit the title and save now.
 * - A save started when an editor is left (unmount) is tracked until it settles.
 */
export type PendingEditsFlusher = () => Promise<void>;

export interface PendingEditsRegistry {
  /** Returns the unregister function. */
  register: (flusher: PendingEditsFlusher) => () => void;
  /** Keeps `save` alive in `flushAll` until it settles. */
  track: (save: Promise<void>) => void;
  /** Runs every flusher and waits for every tracked save; never rejects. */
  flushAll: () => Promise<void>;
}

export function createPendingEditsRegistry(): PendingEditsRegistry {
  const flushers = new Set<PendingEditsFlusher>();
  const inFlight = new Set<Promise<void>>();

  function track(save: Promise<void>) {
    const settled = save.then(
      () => undefined,
      () => undefined
    );
    inFlight.add(settled);
    void settled.then(() => inFlight.delete(settled));
  }

  return {
    register(flusher) {
      flushers.add(flusher);
      return () => {
        flushers.delete(flusher);
      };
    },
    track,
    async flushAll() {
      const runs = [...flushers].map(flusher =>
        Promise.resolve()
          .then(flusher)
          .catch(() => undefined)
      );
      await Promise.all([...runs, ...inFlight]);
    }
  };
}

/** The app-wide registry (one webview, one window). */
export const pendingEdits = createPendingEditsRegistry();
