import { useRef, useState } from 'react';
import { listNotes } from '../api/note-client';
import type { NoteSummaryDto } from '../api/note.contracts';

export interface NoteCatalog {
  /** Every note summary from the last `reload` (empty before the first). */
  notes: NoteSummaryDto[];
  /** Fetches a fresh snapshot of every note; failures keep the last one. */
  reload: () => Promise<void>;
}

/**
 * All notes, independent of the sidebar search (the command palette lists
 * every note even while the sidebar shows search results). Loaded on demand
 * from an event handler, never on mount.
 */
export function useNoteCatalog(): NoteCatalog {
  const [notes, setNotes] = useState<NoteSummaryDto[]>([]);
  const requestTokenRef = useRef(0);

  async function reload(): Promise<void> {
    const token = ++requestTokenRef.current;
    try {
      const result = await listNotes();
      if (token === requestTokenRef.current) {
        setNotes(result);
      }
    } catch {
      // Keep the previous snapshot; the palette still lists commands.
    }
  }

  return { notes, reload };
}
