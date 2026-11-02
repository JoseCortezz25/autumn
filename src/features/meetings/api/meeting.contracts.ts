/** Wire contracts mirroring `src-tauri/src/features/meetings/dto.rs`. */

export const MEETING_STATUSES = {
  draft: 'draft',
  recording: 'recording',
  paused: 'paused',
  ended: 'ended'
} as const;

export type MeetingStatus =
  (typeof MEETING_STATUSES)[keyof typeof MEETING_STATUSES];

/** Sent to the main window after any recording command, from the page or the popup. */
export const MEETING_CHANGED_EVENT = 'meeting-changed';

export interface MeetingChangedPayload {
  meetingId: string;
}

export interface MeetingDto {
  id: string;
  title: string;
  status: MeetingStatus;
  startedAt: number | null;
  endedAt: number | null;
  /** The meeting's note id, or `null` for a row whose note is gone. */
  noteId: string | null;
  /** Recording file name only (no directory), or `null` before the first recording. */
  recordingFile: string | null;
  /** Milliseconds recorded before the running segment (paused time excluded). */
  activeMs: number;
  /** Start of the running segment, or `null` while draft, paused or ended. */
  runningSince: number | null;
  isMuted: boolean;
  createdAt: number;
  updatedAt: number;
  version: number;
}

/** Voice-meter level, 0..1 (the loudest microphone peak since the last read). */
export interface MeetingLevelDto {
  level: number;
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
