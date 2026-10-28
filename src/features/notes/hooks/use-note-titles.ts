import { useEffect, useRef, useState } from 'react';
import { listNoteTitles } from '../api/note-client';
import {
  EMPTY_LINK_TITLE_INDEX,
  buildLinkTitleIndex
} from '../model/link-resolution';
import type { LinkTitleIndex } from '../model/link-resolution';
import { useNotesChanged } from './use-notes-changed';

export interface NoteTitles {
  index: LinkTitleIndex;
  refresh: () => void;
}

/**
 * Every note title, for `[[` autocomplete and link styling. Refreshed on
 * mount, on external changes, and when the caller asks (after a rename).
 */
export function useNoteTitles(): NoteTitles {
  const [index, setIndex] = useState<LinkTitleIndex>(EMPTY_LINK_TITLE_INDEX);
  const tokenRef = useRef(0);

  function refresh() {
    const token = ++tokenRef.current;
    listNoteTitles()
      .then(entries => {
        if (token === tokenRef.current) {
          setIndex(buildLinkTitleIndex(entries));
        }
      })
      .catch(() => {
        // Links still work without titles; they just render as unresolved.
      });
  }

  useEffect(() => {
    refresh();
    return () => {
      tokenRef.current += 1;
    };
    // Loads once per mount; later refreshes come from events and saves.
  }, []);

  useNotesChanged(refresh);

  return { index, refresh };
}
