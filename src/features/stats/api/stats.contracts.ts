/** Wire contracts mirroring `NoteStatsDto` in `src-tauri/src/features/notes/dto.rs`. */

export interface DailyNoteCountDto {
  /** Local calendar day, `YYYY-MM-DD`, bucketed with the requested offset. */
  day: string;
  count: number;
}

export interface NoteStatsDto {
  totalNotes: number;
  totalGroups: number;
  /** Distinct (source note, target title) references in the link index. */
  totalLinks: number;
  /** Every day with at least one (non-deleted) note created, ascending. */
  dailyCounts: DailyNoteCountDto[];
}

export interface GetNoteStatsRequest {
  /** Minutes east of UTC; Rust accepts -720..=840. */
  tzOffsetMinutes: number;
}
