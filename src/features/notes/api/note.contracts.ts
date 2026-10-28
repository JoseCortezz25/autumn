/** Wire contracts mirroring `src-tauri/src/features/notes/dto.rs`. */

export interface NoteSummaryDto {
  id: string;
  title: string;
  groupId: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface NoteDto extends NoteSummaryDto {
  content: string;
}

export interface CreateNoteRequest {
  title?: string;
  content?: string;
  groupId?: string;
}

export interface UpdateNoteRequest {
  noteId: string;
  title: string;
  content: string;
  expectedVersion: number;
}

export interface MoveNoteToGroupRequest {
  noteId: string;
  groupId: string | null;
}

export const NOTES_CHANGED_EVENT = 'notes-changed';

export interface NotesChangedPayload {
  source: 'external';
}
