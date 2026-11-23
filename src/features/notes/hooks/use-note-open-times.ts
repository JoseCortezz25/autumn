import { useEffect, useRef, useState } from 'react';
import type { NoteSummaryDto } from '../api/note.contracts';
import {
  keepOpenTimesOfNotes,
  newlyVisibleNoteIds,
  recordNoteOpens
} from '../model/recent-notes';
import type { NoteOpenTimes } from '../model/recent-notes';
import { browserLocalStorage } from '../model/browser-storage';
import {
  readNoteOpenTimes,
  writeNoteOpenTimes
} from '../model/recent-notes-storage';

/** Separator of the visible note ids key (note ids are UUIDs). */
const ID_SEPARATOR = ',';

export interface NoteOpenTimesOptions {
  /** The sidebar note list (search results while filtering). */
  notes: ReadonlyArray<NoteSummaryDto>;
  /** `notes` holds every note: ids missing from it were deleted. */
  isFullList: boolean;
  /** Notes shown in the main area right now, one per pane (empty: Home). */
  visibleNoteIds: ReadonlyArray<string>;
}

/**
 * When each note was last opened in this app (navigation history), restored
 * from and saved to this device's localStorage.
 *
 * A note counts as opened when it becomes visible in a pane. Every way of
 * opening a note (sidebar, tabs, palette, links, graph, drops, a new note, a
 * restored session) goes through the tab layout, whose visible panes the
 * shell passes in, so this is the one place opens are recorded.
 */
export function useNoteOpenTimes({
  notes,
  isFullList,
  visibleNoteIds
}: NoteOpenTimesOptions): NoteOpenTimes {
  const [openTimes, setOpenTimes] = useState<NoteOpenTimes>(() =>
    readNoteOpenTimes(browserLocalStorage())
  );
  const visibleKey = visibleNoteIds.join(ID_SEPARATOR);
  /** Notes that were visible after the previous change (not re-recorded). */
  const shownIdsRef = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const visibleIds = visibleKey === '' ? [] : visibleKey.split(ID_SEPARATOR);
    const previous = shownIdsRef.current;
    shownIdsRef.current = new Set(visibleIds);
    const openedIds = newlyVisibleNoteIds(previous, visibleIds);
    if (openedIds.length > 0) {
      const now = Date.now();
      setOpenTimes(current => recordNoteOpens(current, openedIds, now));
    }
  }, [visibleKey]);

  // Deleted notes (here or by another process) are forgotten once the full
  // list shows they are gone; the sidebar already hides them before that.
  useEffect(() => {
    if (isFullList) {
      setOpenTimes(current => keepOpenTimesOfNotes(current, notes));
    }
  }, [notes, isFullList]);

  useEffect(() => {
    writeNoteOpenTimes(browserLocalStorage(), openTimes);
  }, [openTimes]);

  return openTimes;
}
