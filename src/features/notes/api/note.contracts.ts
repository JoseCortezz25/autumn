/** Wire contracts mirroring `src-tauri/src/features/notes/dto.rs`. */

/** Mirrors `NoteKind` in `dto.rs`. A `meeting` note has a meetings row. */
export const NOTE_KINDS = {
  page: 'page',
  meeting: 'meeting'
} as const;

export type NoteKind = (typeof NOTE_KINDS)[keyof typeof NOTE_KINDS];

export interface NoteSummaryDto {
  id: string;
  title: string;
  kind: NoteKind;
  groupId: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
  /** Host note for an ordinary child page; `null` for a top-level note. */
  parentId: string | null;
  /** Database id when this note is a row of a database; otherwise `null`. */
  databaseId: string | null;
}

export interface NoteDto extends NoteSummaryDto {
  content: string;
}

export interface CreateNoteRequest {
  title?: string;
  content?: string;
  groupId?: string;
  /** Existing note to create the page under; omitted or `null` for top level. */
  parentId?: string | null;
}

export interface UpdateNoteRequest {
  noteId: string;
  title: string;
  content: string;
  expectedVersion: number;
}

export interface MoveNoteToParentRequest {
  noteId: string;
  expectedVersion: number;
  /** `null` makes the note top-level. */
  parentId: string | null;
}

export interface MoveNoteToGroupRequest {
  noteId: string;
  groupId: string | null;
}

/** Mirrors `NoteTitleDto` (oldest first: the link resolution order). */
export interface NoteTitleDto {
  id: string;
  title: string;
  createdAt: number;
}

export interface ResolveNoteLinkResponse {
  /** `null` when no note has that title (an unresolved link). */
  noteId: string | null;
}

export interface BacklinkDto {
  note: NoteSummaryDto;
  snippet: string;
  linkCount: number;
}

export const NOTES_CHANGED_EVENT = 'notes-changed';

export interface NotesChangedPayload {
  source: 'external';
}
