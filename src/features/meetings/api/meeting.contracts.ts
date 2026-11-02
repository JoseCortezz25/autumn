/** Wire contracts mirroring `src-tauri/src/features/meetings/dto.rs`. */

export const MEETING_STATUSES = {
  draft: 'draft',
  recording: 'recording',
  ended: 'ended'
} as const;

export type MeetingStatus =
  (typeof MEETING_STATUSES)[keyof typeof MEETING_STATUSES];

export const MAX_MEETING_TITLE_CHARS = 200;

export interface MeetingDto {
  id: string;
  title: string;
  status: MeetingStatus;
  startedAt: number | null;
  endedAt: number | null;
  /** Manual-notes note id, or `null` once that note was deleted on its own. */
  noteId: string | null;
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface MeetingSegmentDto {
  position: number;
  startMs: number;
  endMs: number;
  speaker: string | null;
  text: string;
}

export interface MeetingDetailDto {
  meeting: MeetingDto;
  segments: MeetingSegmentDto[];
}
