/** Wire contracts mirroring `src-tauri/src/features/meetings/dto.rs`. */

export const MEETING_STATUSES = {
  draft: 'draft',
  recording: 'recording',
  paused: 'paused',
  ended: 'ended'
} as const;

export type MeetingStatus =
  (typeof MEETING_STATUSES)[keyof typeof MEETING_STATUSES];

/**
 * Where the meeting happens, chosen before the recording starts. `inPerson`
 * records the microphone only; `virtual` (a call in Teams, Meet, Zoom...) also
 * records system audio, the other participants.
 */
export const MEETING_KINDS = {
  inPerson: 'inPerson',
  virtual: 'virtual'
} as const;

export type MeetingKind = (typeof MEETING_KINDS)[keyof typeof MEETING_KINDS];

/** The two tracks of a meeting: the microphone ("You") and system audio ("Others"). */
export const AUDIO_SOURCES = {
  microphone: 'microphone',
  system: 'system'
} as const;

export type AudioSource = (typeof AUDIO_SOURCES)[keyof typeof AUDIO_SOURCES];

/**
 * Sent to the main window and the popup after any recording command, from
 * either window (and after a detected call starts recording).
 */
export const MEETING_CHANGED_EVENT = 'meeting-changed';

export interface MeetingChangedPayload {
  meetingId: string;
}

/** Sent to the popup when Rust shows or hides it. */
export const MEETING_POPUP_VISIBILITY_EVENT =
  'meeting-popup-visibility-changed';

export interface MeetingPopupVisibilityPayload {
  isVisible: boolean;
}

/** Mirrors `MAX_MEETING_NOTES_BYTES` in the Rust core (contract §14). */
export const MAX_MEETING_NOTES_BYTES = 262_144;

/** Mirrors `MAX_MEETING_TITLE_CHARS` (the note title limit). */
export const MAX_MEETING_TITLE_CHARS = 200;

export interface MeetingDto {
  id: string;
  title: string;
  status: MeetingStatus;
  /** Stored when the recording starts; `virtual` until then. */
  kind: MeetingKind;
  startedAt: number | null;
  endedAt: number | null;
  /** The note that hosts the meeting (its block is a marker line there). */
  noteId: string;
  /** The meeting's own notes (Markdown), at most `MAX_MEETING_NOTES_BYTES`. */
  notes: string;
  /** Revision of `notes`; `update_meeting_notes` sends it back. */
  notesVersion: number;
  /** Microphone recording file name only (no directory), or `null` before the first recording. */
  recordingFile: string | null;
  /** System-audio file name only, or `null` when system audio is not (or was not) recorded. */
  systemRecordingFile: string | null;
  /** Milliseconds recorded before the running segment (paused time excluded). */
  activeMs: number;
  /** Start of the running segment, or `null` while draft, paused or ended. */
  runningSince: number | null;
  isMicrophoneMuted: boolean;
  isSystemMuted: boolean;
  createdAt: number;
  updatedAt: number;
  version: number;
}

/**
 * Voice-meter levels per track since the last read, each 0..1 (0 while paused
 * or muted). Already perceptual: Rust maps the chunk RMS from -60 dBFS (0) to
 * 0 dBFS (1), so the UI draws it as is. `system` is `null` when system audio
 * is not recorded.
 */
export interface MeetingLevelDto {
  microphone: number;
  system: number | null;
  /** The call-audio track records only exact digital silence (permission). */
  isSystemAudioSilent: boolean;
}

export interface MeetingSegmentDto {
  position: number;
  startMs: number;
  endMs: number;
  speaker: string | null;
  /** The track the line was heard on. */
  source: AudioSource;
  text: string;
}

export interface MeetingDetailDto {
  meeting: MeetingDto;
  segments: MeetingSegmentDto[];
}
