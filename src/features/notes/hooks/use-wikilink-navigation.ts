import { useEffect, useRef } from 'react';
import { resolveNoteLink } from '../api/note-client';

export interface WikilinkNavigationHandlers {
  /** The link resolves: open that note. */
  onOpenNote: (noteId: string) => void;
  /** Unresolved link: create a note with this title and open it. */
  onCreateNote: (title: string) => void;
  onError: (error: unknown) => void;
}

/**
 * Follows a `[[target]]` link: asks the core which note it resolves to
 * (contract §9.2) and opens it, or creates the missing note.
 */
export function useWikilinkNavigation(handlers: WikilinkNavigationHandlers) {
  const handlersRef = useRef(handlers);
  const tokenRef = useRef(0);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  async function openWikilink(target: string): Promise<void> {
    const token = ++tokenRef.current;
    try {
      const noteId = await resolveNoteLink(target);
      if (token !== tokenRef.current) {
        return;
      }
      if (noteId) {
        handlersRef.current.onOpenNote(noteId);
      } else {
        handlersRef.current.onCreateNote(target.trim());
      }
    } catch (error: unknown) {
      if (token === tokenRef.current) {
        handlersRef.current.onError(error);
      }
    }
  }

  return { openWikilink };
}
