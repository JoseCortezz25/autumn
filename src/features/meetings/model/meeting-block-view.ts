import type { MeetingKind } from '../api/meeting.contracts';

/**
 * What a meeting block shows that is not stored: its open tab and the kind
 * picked before the recording starts. Kept per meeting id for the session, so
 * a block the Live editor destroys off screen (or a second block of the same
 * meeting) comes back the way it was left.
 */
export const MEETING_BLOCK_TABS = {
  notes: 'notes',
  transcript: 'transcript'
} as const;

export type MeetingBlockTab =
  (typeof MEETING_BLOCK_TABS)[keyof typeof MEETING_BLOCK_TABS];

export interface MeetingBlockView {
  tab: MeetingBlockTab;
  /** `null`: follow the stored kind. */
  pickedKind: MeetingKind | null;
}

export const DEFAULT_MEETING_BLOCK_VIEW: MeetingBlockView = {
  tab: MEETING_BLOCK_TABS.notes,
  pickedKind: null
};

const views = new Map<string, MeetingBlockView>();

export function meetingBlockViewOf(meetingId: string): MeetingBlockView {
  return views.get(meetingId) ?? DEFAULT_MEETING_BLOCK_VIEW;
}

export function rememberMeetingBlockView(
  meetingId: string,
  view: MeetingBlockView
): void {
  views.set(meetingId, view);
}
