import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import { NOTES_CHANGED_EVENT } from './note.contracts';
import { splitQuickNoteText } from '../model/quick-note';
import type {
  BacklinkDto,
  CreateNoteRequest,
  MoveNoteToGroupRequest,
  MoveNoteToParentRequest,
  NoteDto,
  NoteSummaryDto,
  NoteTitleDto,
  NotesChangedPayload,
  ReorderNoteRequest,
  ResolveNoteLinkResponse,
  SetNoteIconRequest,
  UpdateNoteRequest
} from './note.contracts';

export function listNotes(): Promise<NoteSummaryDto[]> {
  return ipcInvoke<NoteSummaryDto[]>('list_notes');
}

export function searchNotes(query: string): Promise<NoteSummaryDto[]> {
  return ipcInvoke<NoteSummaryDto[]>('search_notes', { request: { query } });
}

export function getNote(noteId: string): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('get_note', { request: { noteId } });
}

export function createNote(request: CreateNoteRequest): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('create_note', { request });
}

export function updateNote(request: UpdateNoteRequest): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('update_note', { request });
}

export function deleteNote(noteId: string): Promise<void> {
  return ipcInvoke<void>('delete_note', { request: { noteId } });
}

export function moveNoteToGroup(
  request: MoveNoteToGroupRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('move_note_to_group', { request });
}

export function reorderNote(request: ReorderNoteRequest): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('reorder_note', { request });
}

/** Pins a note to the sidebar; an already pinned note keeps its pin time. */
export function pinNote(noteId: string): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('pin_note', { request: { noteId } });
}

/** Removes a note's pin (a no-op when it is not pinned). */
export function unpinNote(noteId: string): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('unpin_note', { request: { noteId } });
}

/** Updates or clears a note's icon and tint color without bumping `version`. */
export function setNoteIcon(request: SetNoteIconRequest): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('set_note_icon', { request });
}

export function moveNoteToParent(
  request: MoveNoteToParentRequest
): Promise<NoteDto> {
  return ipcInvoke<NoteDto>('move_note_to_parent', { request });
}

export function listNoteTitles(): Promise<NoteTitleDto[]> {
  return ipcInvoke<NoteTitleDto[]>('list_note_titles');
}

/** Note a `[[title]]` link opens, or `null` when unresolved. */
export async function resolveNoteLink(title: string): Promise<string | null> {
  const response = await ipcInvoke<ResolveNoteLinkResponse>(
    'resolve_note_link',
    { request: { title } }
  );
  return response.noteId;
}

export function getBacklinks(noteId: string): Promise<BacklinkDto[]> {
  return ipcInvoke<BacklinkDto[]>('get_backlinks', { request: { noteId } });
}

/** Fires when another process (e.g. the MCP server) committed changes. */
export function onNotesChanged(
  handler: (payload: NotesChangedPayload) => void
): Promise<UnlistenFn> {
  return ipcListen<NotesChangedPayload>(NOTES_CHANGED_EVENT, handler);
}

/**
 * Quick-note overlay: creates a top-level note from raw text (first line as
 * title) and tells the main window to refresh. Resolves `null` for blank text.
 */
export async function createNoteFromText(
  text: string
): Promise<NoteDto | null> {
  const draft = splitQuickNoteText(text);
  if (draft === null) {
    return null;
  }
  const note = await createNote({ title: draft.title, content: draft.content });
  // The note is already saved; a missing refresh only delays the main window.
  await notifyNotesChanged().catch(() => undefined);
  return note;
}

/** Tells the main window that the overlay committed a note. */
export function notifyNotesChanged(): Promise<void> {
  return ipcInvoke<void>('notify_notes_changed');
}

/** Hides the quick-note overlay window (it is reused, never destroyed). */
export function hideQuickNote(): Promise<void> {
  return ipcInvoke<void>('hide_quick_note');
}
