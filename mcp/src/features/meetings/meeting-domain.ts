/**
 * Read model of a meeting (contract §14). This server only reads meetings:
 * the Rust core is their only writer.
 */
import { AppError } from '../../shared/app-error';
import { parseUuid } from '../../shared/text-rules';

export type MeetingId = string & { readonly brand: 'MeetingId' };

/** `paused` is a `recording` row with `paused_at` set. */
export const MEETING_STATUSES = [
  'draft',
  'recording',
  'paused',
  'ended'
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MEETING_KINDS = ['in_person', 'virtual'] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number];

export const AUDIO_SOURCES = ['microphone', 'system'] as const;
export type AudioSource = (typeof AUDIO_SOURCES)[number];

export interface MeetingSegment {
  position: number;
  startMs: number;
  endMs: number;
  speaker: string | null;
  source: AudioSource;
  text: string;
}

export interface Meeting {
  id: MeetingId;
  noteId: string;
  title: string;
  status: MeetingStatus;
  kind: MeetingKind;
  startedAt: number | null;
  endedAt: number | null;
  /** The meeting's own Markdown notes (not its host note's content). */
  notes: string;
  createdAt: number;
  updatedAt: number;
  segments: MeetingSegment[];
}

export interface MeetingSummary {
  id: MeetingId;
  noteId: string;
  noteTitle: string;
  title: string;
  status: MeetingStatus;
  kind: MeetingKind;
  startedAt: number | null;
  endedAt: number | null;
  segmentCount: number;
  snippet: string | null;
  createdAt: number;
  updatedAt: number;
}

export function parseMeetingId(raw: string): MeetingId {
  const id = parseUuid(raw);
  if (id === null) {
    throw AppError.validation('The meeting id is not valid.');
  }
  return id as MeetingId;
}
