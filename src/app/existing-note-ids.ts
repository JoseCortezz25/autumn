import type { NoteList } from '@/features/notes/hooks/use-note-list';

/**
 * Every existing note id, or `null` while the sidebar list cannot tell (it is
 * loading, or holds search results). `isSearching` flips as soon as the query
 * is cleared, before the full list lands, so the stale search results must
 * not be read as "every note": tabs and split panes of notes outside them
 * would close although those notes still exist.
 */
export function existingNoteIds(
  noteList: Pick<NoteList, 'notes' | 'isFullList'>
): string[] | null {
  return noteList.isFullList ? noteList.notes.map(note => note.id) : null;
}
