import { browserLocalStorage } from './browser-storage';

const STORAGE_KEY = 'autumn.full-width-notes';

/** Per-device page layout; shared by all open views of a note. */
export function createPageWidthStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
) {
  let ids = new Set<string>();
  try {
    const saved: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    if (Array.isArray(saved)) {
      ids = new Set(
        saved.filter(
          (id): id is string => typeof id === 'string' && id.length > 0
        )
      );
    }
  } catch {
    // A missing or invalid preference uses the normal page width.
  }
  const listeners = new Set<() => void>();

  function saveAndNotify() {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify([...ids]));
    } catch {
      // The preference remains active for this session.
    }
    for (const listener of listeners) listener();
  }

  function setFullWidth(id: string, enabled: boolean) {
    if (!id || ids.has(id) === enabled) return;
    if (enabled) ids.add(id);
    else ids.delete(id);
    saveAndNotify();
  }

  return {
    isFullWidth: (id: string) => ids.has(id),
    setFullWidth,
    toggle: (id: string) => setFullWidth(id, !ids.has(id)),
    /** Forgets notes that no longer exist. */
    prune(validIds: ReadonlySet<string>) {
      const removed = [...ids].filter(id => !validIds.has(id));
      if (removed.length === 0) return;
      for (const id of removed) ids.delete(id);
      saveAndNotify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

export const pageWidthStore = createPageWidthStore(browserLocalStorage());
