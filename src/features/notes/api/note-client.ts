import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import { NOTES_CHANGED_EVENT } from './note.contracts';
import type {
  CreateNoteRequest,
  MoveNoteToGroupRequest,
  NoteDto,
  NoteSummaryDto,
  NotesChangedPayload,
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

/** Fires when another process (e.g. the MCP server) committed changes. */
export function onNotesChanged(
  handler: (payload: NotesChangedPayload) => void
): Promise<UnlistenFn> {
  return ipcListen<NotesChangedPayload>(NOTES_CHANGED_EVENT, handler);
}
