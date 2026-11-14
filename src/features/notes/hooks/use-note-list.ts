import { useEffect, useRef, useState } from 'react';
import {
  createNote,
  deleteNote,
  listNotes,
  moveNoteToGroup,
  moveNoteToParent,
  reorderNote,
  searchNotes
} from '../api/note-client';
import type {
  CreateNoteRequest,
  NoteDto,
  NotePlacement,
  NoteSummaryDto
} from '../api/note.contracts';

export type NoteListStatus = 'loading' | 'ready' | 'error';

export interface NoteList {
  notes: NoteSummaryDto[];
  query: string;
  status: NoteListStatus;
  isSearching: boolean;
  refresh: () => Promise<void>;
  setQuery: (query: string) => void;
  create: (request: CreateNoteRequest) => Promise<NoteDto>;
  remove: (noteId: string) => Promise<void>;
  moveToGroup: (noteId: string, groupId: string | null) => Promise<void>;
  /** Makes an ordinary child page top-level (`parentId` null). */
  moveToTopLevel: (noteId: string, expectedVersion: number) => Promise<void>;
  /** Places a top-level note before/after another (adopting its group). */
  reorder: (
    noteId: string,
    anchorNoteId: string,
    placement: NotePlacement
  ) => Promise<void>;
}

/** Note summaries for the sidebar (all notes, or search results). */
export function useNoteList(): NoteList {
  const [notes, setNotes] = useState<NoteSummaryDto[]>([]);
  const [query, setQueryState] = useState('');
  const [status, setStatus] = useState<NoteListStatus>('loading');
  const queryRef = useRef('');
  const requestTokenRef = useRef(0);

  async function load(nextQuery: string): Promise<void> {
    const token = ++requestTokenRef.current;
    try {
      const result =
        nextQuery.trim().length > 0
          ? await searchNotes(nextQuery)
          : await listNotes();
      if (token === requestTokenRef.current) {
        setNotes(result);
        setStatus('ready');
      }
    } catch {
      if (token === requestTokenRef.current) {
        setStatus('error');
      }
    }
  }

  useEffect(() => {
    void load(queryRef.current);
  }, []);

  function refresh(): Promise<void> {
    return load(queryRef.current);
  }

  function setQuery(nextQuery: string) {
    queryRef.current = nextQuery;
    setQueryState(nextQuery);
    void load(nextQuery);
  }

  async function create(request: CreateNoteRequest): Promise<NoteDto> {
    const note = await createNote(request);
    await refresh();
    return note;
  }

  async function remove(noteId: string): Promise<void> {
    await deleteNote(noteId);
    await refresh();
  }

  async function moveToGroup(
    noteId: string,
    groupId: string | null
  ): Promise<void> {
    await moveNoteToGroup({ noteId, groupId });
    await refresh();
  }

  async function moveToTopLevel(
    noteId: string,
    expectedVersion: number
  ): Promise<void> {
    await moveNoteToParent({ noteId, expectedVersion, parentId: null });
    await refresh();
  }

  async function reorder(
    noteId: string,
    anchorNoteId: string,
    placement: NotePlacement
  ): Promise<void> {
    await reorderNote({ noteId, anchorNoteId, placement });
    await refresh();
  }

  return {
    notes,
    query,
    status,
    isSearching: query.trim().length > 0,
    refresh,
    setQuery,
    create,
    remove,
    moveToGroup,
    moveToTopLevel,
    reorder
  };
}
