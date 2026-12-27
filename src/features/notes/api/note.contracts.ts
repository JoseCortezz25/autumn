/** Wire contracts mirroring `src-tauri/src/features/notes/dto.rs`. */

export interface NoteSummaryDto {
  id: string;
  title: string;
  groupId: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
  /** Host note for an ordinary child page; `null` for a top-level note. */
  parentId: string | null;
  /** Database id when this note is a row of a database; otherwise `null`. */
  databaseId: string | null;
  /** Manual order among the top-level notes of its group (lower first). */
  position: number;
  /** When the note was pinned to the sidebar (epoch ms); `null`: not pinned. */
  pinnedAt: number | null;
  /** Phosphor Duotone icon slug; `null` renders the default note icon. */
  icon: string | null;
  /** Closed palette tint color; `null` renders the default color. */
  iconColor: string | null;
}

/** A full note; `position` is only listed on summaries. */
export interface NoteDto extends Omit<NoteSummaryDto, 'position'> {
  content: string;
}

export interface CreateNoteRequest {
  title?: string;
  content?: string;
  groupId?: string;
  /** Existing note to create the page under; omitted or `null` for top level. */
  parentId?: string | null;
  /**
   * Where the child's page marker goes in the parent (contract §13): omitted
   * or `append` adds it at the end; `insertedByCaller` leaves the parent as
   * it is (the editor inserted the block at the caret and saves it).
   */
  pageMarker?: PageMarkerPlacement;
  /** Optional explicit icon slug; omitted assigns a random icon (contract §3.3). */
  icon?: string | null;
  /** Optional explicit tint color; omitted assigns a random color with a random icon. */
  iconColor?: string | null;
}

export interface SetNoteIconRequest {
  noteId: string;
  icon: string | null;
  iconColor: string | null;
}

/** Mirrors `PageMarkerPlacementDto` in `dto.rs`. */
export const PAGE_MARKER_PLACEMENTS = {
  append: 'append',
  insertedByCaller: 'insertedByCaller'
} as const;

export type PageMarkerPlacement =
  (typeof PAGE_MARKER_PLACEMENTS)[keyof typeof PAGE_MARKER_PLACEMENTS];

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

export const NOTE_PLACEMENTS = {
  before: 'before',
  after: 'after'
} as const;

export type NotePlacement =
  (typeof NOTE_PLACEMENTS)[keyof typeof NOTE_PLACEMENTS];

/** Places a top-level note next to another one, adopting the anchor's group. */
export interface ReorderNoteRequest {
  noteId: string;
  anchorNoteId: string;
  placement: NotePlacement;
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
  icon: string | null;
  iconColor: string | null;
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
