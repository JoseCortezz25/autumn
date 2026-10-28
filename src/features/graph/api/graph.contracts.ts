/** Wire contracts mirroring `NoteGraphDto` in `src-tauri/src/features/notes/dto.rs`. */

export interface GraphNoteDto {
  id: string;
  title: string;
  groupId: string | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface GraphLinkDto {
  sourceId: string;
  /** `null` for an unresolved ("ghost") target. */
  targetId: string | null;
  targetKey: string;
  targetTitle: string;
}

export interface NoteGraphDto {
  notes: GraphNoteDto[];
  links: GraphLinkDto[];
}
