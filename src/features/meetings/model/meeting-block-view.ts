import type { MeetingKind, MeetingStatus } from '../api/meeting.contracts';
import { MEETING_STATUSES } from '../api/meeting.contracts';

/**
 * What a meeting block shows that is not stored: its open tab, whether it is
 * collapsed to its row, and the kind picked before the recording starts.
 * Kept per meeting id for the session, so a block the Live editor destroys
 * off screen (or a second block of the same meeting) comes back the way it
 * was left.
 */
export const MEETING_BLOCK_TABS = {
  notes: 'notes',
  transcript: 'transcript'
} as const;

export type MeetingBlockTab =
  (typeof MEETING_BLOCK_TABS)[keyof typeof MEETING_BLOCK_TABS];

export interface MeetingBlockView {
  /** `null`: not picked yet, the tab that has content opens. */
  tab: MeetingBlockTab | null;
  /** Only the row shows; the notes and the transcript are hidden. */
  isCollapsed: boolean;
  /** `null`: follow the stored kind. */
  pickedKind: MeetingKind | null;
}

export const DEFAULT_MEETING_BLOCK_VIEW: MeetingBlockView = {
  tab: null,
  isCollapsed: false,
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

/**
 * The three looks of the block's row: a draft (title, kind, Start), a live
 * recording (dot, timer, meters, Pause, Stop; also while paused) and an
 * ended meeting (title, date, duration).
 */
export const MEETING_BLOCK_PHASES = {
  draft: 'draft',
  live: 'live',
  ended: 'ended'
} as const;

export type MeetingBlockPhase =
  (typeof MEETING_BLOCK_PHASES)[keyof typeof MEETING_BLOCK_PHASES];

export function meetingBlockPhaseOf(status: MeetingStatus): MeetingBlockPhase {
  switch (status) {
    case MEETING_STATUSES.draft:
      return MEETING_BLOCK_PHASES.draft;
    case MEETING_STATUSES.recording:
    case MEETING_STATUSES.paused:
      return MEETING_BLOCK_PHASES.live;
    case MEETING_STATUSES.ended:
      return MEETING_BLOCK_PHASES.ended;
  }
}

/**
 * The Notes | Transcript tabs show only once there is a transcript to read:
 * before that the block shows its notes alone (the transcription's progress,
 * or why there is no transcript, is a line above them).
 */
export function hasMeetingBlockTabs(
  phase: MeetingBlockPhase,
  hasTranscript: boolean
): boolean {
  return phase === MEETING_BLOCK_PHASES.ended && hasTranscript;
}

/**
 * The tab a block opens on when it mounts. An ended meeting opens on the
 * notes the user wrote, else on its transcript; a meeting not ended yet
 * opens on its notes (its transcript does not exist yet).
 */
export function openingMeetingBlockTab(
  isEndedAtMount: boolean,
  notesAtMount: string
): MeetingBlockTab {
  return isEndedAtMount && notesAtMount.trim() === ''
    ? MEETING_BLOCK_TABS.transcript
    : MEETING_BLOCK_TABS.notes;
}

export interface MeetingBlockTabInputs {
  /** The tab picked this session, or `null`. */
  picked: MeetingBlockTab | null;
  hasTabs: boolean;
  /** `openingMeetingBlockTab` at mount. */
  openingTab: MeetingBlockTab;
  /** The notes were focused or edited since the block mounted. */
  hasUsedNotes: boolean;
}

/**
 * The tab the block shows. Without tabs it is the notes. A picked tab wins.
 * Once the user worked in the notes, they stay: a transcript arriving
 * later never takes the panel away under the caret. Otherwise the tab the
 * block opened on.
 */
export function resolveMeetingBlockTab({
  picked,
  hasTabs,
  openingTab,
  hasUsedNotes
}: MeetingBlockTabInputs): MeetingBlockTab {
  if (!hasTabs) {
    return MEETING_BLOCK_TABS.notes;
  }
  if (picked !== null) {
    return picked;
  }
  return hasUsedNotes ? MEETING_BLOCK_TABS.notes : openingTab;
}

/**
 * What a collapsed block marks on its row because its hidden body holds it:
 * notes that could not be saved, or a transcription that failed. The row's
 * own failures (a rename, a recording command) show under the row anyway.
 */
export const MEETING_BLOCK_ATTENTIONS = {
  notes: 'notes',
  transcription: 'transcription'
} as const;

export type MeetingBlockAttention =
  (typeof MEETING_BLOCK_ATTENTIONS)[keyof typeof MEETING_BLOCK_ATTENTIONS];

export interface MeetingBlockAttentionInputs {
  /** A notes conflict, notes too long, or a failed save. */
  hasNotesIssue: boolean;
  isTranscriptionFailed: boolean;
  /** Starting or cancelling the transcription failed. */
  hasTranscriptionError: boolean;
}

/** Unsaved notes come first: they are the user's own words. */
export function meetingBlockAttentionOf({
  hasNotesIssue,
  isTranscriptionFailed,
  hasTranscriptionError
}: MeetingBlockAttentionInputs): MeetingBlockAttention | null {
  if (hasNotesIssue) {
    return MEETING_BLOCK_ATTENTIONS.notes;
  }
  if (isTranscriptionFailed || hasTranscriptionError) {
    return MEETING_BLOCK_ATTENTIONS.transcription;
  }
  return null;
}
