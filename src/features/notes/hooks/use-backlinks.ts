import { useEffect, useRef, useState } from 'react';
import { getBacklinks } from '../api/note-client';
import type { BacklinkDto } from '../api/note.contracts';
import { useNotesChanged } from './use-notes-changed';

export interface Backlinks {
  items: BacklinkDto[];
  isLoaded: boolean;
  refresh: () => void;
}

/**
 * Notes linking to `noteId` (Linked mentions). Mount one per note
 * (`key={noteId}`); late responses for a previous request are discarded.
 */
export function useBacklinks(noteId: string): Backlinks {
  const [items, setItems] = useState<BacklinkDto[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const tokenRef = useRef(0);

  function refresh() {
    const token = ++tokenRef.current;
    getBacklinks(noteId)
      .then(result => {
        if (token === tokenRef.current) {
          setItems(result);
          setIsLoaded(true);
        }
      })
      .catch(() => {
        if (token === tokenRef.current) {
          setItems([]);
          setIsLoaded(true);
        }
      });
  }

  useEffect(() => {
    refresh();
    return () => {
      tokenRef.current += 1;
    };
    // `refresh` only reads refs and the note id.
  }, [noteId]);

  useNotesChanged(refresh);

  return { items, isLoaded, refresh };
}
