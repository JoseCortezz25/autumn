import type { Database } from 'bun:sqlite';
import { AppError } from '../../shared/app-error';
import type {
  AudioSource,
  Meeting,
  MeetingId,
  MeetingKind,
  MeetingSegment,
  MeetingStatus
} from './meeting-domain';
import { AUDIO_SOURCES, MEETING_KINDS } from './meeting-domain';

export interface MeetingWithTranscript {
  id: MeetingId;
  noteId: string;
  noteTitle: string;
  title: string;
  status: MeetingStatus;
  kind: MeetingKind;
  startedAt: number | null;
  endedAt: number | null;
  notes: string;
  createdAt: number;
  updatedAt: number;
  segmentCount: number;
  transcriptText: string;
}

export interface ListMeetingsFilter {
  noteId?: string;
  status?: MeetingStatus;
  kind?: MeetingKind;
}

/** Persistence rows; never leave this module. */
interface MeetingRow {
  id: string;
  note_id: string;
  title: string;
  status: string;
  paused_at: number | null;
  kind: string;
  started_at: number | null;
  ended_at: number | null;
  notes: string;
  created_at: number;
  updated_at: number;
}

interface SegmentRow {
  position: number;
  start_ms: number;
  end_ms: number;
  speaker: string | null;
  source: string;
  text: string;
}

function toStatus(row: MeetingRow): MeetingStatus {
  switch (row.status) {
    case 'draft':
    case 'ended':
      return row.status;
    case 'recording':
      return row.paused_at === null ? 'recording' : 'paused';
    default:
      throw AppError.internal('A stored meeting status is not valid.');
  }
}

function isKind(value: string): value is MeetingKind {
  return (MEETING_KINDS as readonly string[]).includes(value);
}

function isSource(value: string): value is AudioSource {
  return (AUDIO_SOURCES as readonly string[]).includes(value);
}

function toSegment(row: SegmentRow): MeetingSegment {
  if (!isSource(row.source)) {
    throw AppError.internal('A stored audio source is not valid.');
  }
  return {
    position: row.position,
    startMs: row.start_ms,
    endMs: row.end_ms,
    speaker: row.speaker,
    source: row.source,
    text: row.text
  };
}

/**
 * Read-only SQLite adapter for meetings. Rows without a host note (left by
 * app versions before v7) are never read, like in the Rust core.
 */
export class MeetingRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  list(filter: ListMeetingsFilter = {}): MeetingWithTranscript[] {
    const run = this.#database.transaction((): MeetingWithTranscript[] => {
      const conditions: string[] = ['m.note_id IS NOT NULL'];
      const params: string[] = [];
      if (filter.noteId !== undefined) {
        conditions.push('m.note_id = ?');
        params.push(filter.noteId);
      }
      if (filter.status === 'draft' || filter.status === 'ended') {
        conditions.push('m.status = ?');
        params.push(filter.status);
      } else if (filter.status === 'recording') {
        conditions.push("m.status = 'recording' AND m.paused_at IS NULL");
      } else if (filter.status === 'paused') {
        conditions.push("m.status = 'recording' AND m.paused_at IS NOT NULL");
      }
      if (filter.kind !== undefined) {
        conditions.push('m.kind = ?');
        params.push(filter.kind);
      }
      const rows = this.#database
        .query<
          MeetingRow & {
            note_title: string;
            segment_count: number;
            transcript_text: string | null;
          },
          string[]
        >(
          'SELECT m.id, m.note_id, m.title, m.status, m.paused_at, m.kind, m.started_at, ' +
            'm.ended_at, m.notes, m.created_at, m.updated_at, n.title AS note_title, ' +
            '(SELECT COUNT(*) FROM meeting_segments s WHERE s.meeting_id = m.id) AS segment_count, ' +
            "(SELECT GROUP_CONCAT(text, ' ') FROM (SELECT text FROM meeting_segments s WHERE s.meeting_id = m.id ORDER BY s.position ASC)) AS transcript_text " +
            'FROM meetings m JOIN notes n ON n.id = m.note_id ' +
            `WHERE ${conditions.join(' AND ')} ` +
            'ORDER BY COALESCE(m.started_at, m.created_at) DESC, m.id ASC'
        )
        .all(...params);
      return rows.map(row => {
        if (!isKind(row.kind)) {
          throw AppError.internal('A stored meeting kind is not valid.');
        }
        return {
          id: row.id as MeetingId,
          noteId: row.note_id,
          noteTitle: row.note_title,
          title: row.title,
          status: toStatus(row),
          kind: row.kind,
          startedAt: row.started_at,
          endedAt: row.ended_at,
          notes: row.notes,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          segmentCount: row.segment_count,
          transcriptText: row.transcript_text ?? ''
        };
      });
    });
    return run.deferred();
  }

  get(id: MeetingId): Meeting | null {
    const run = this.#database.transaction((): Meeting | null => {
      const row = this.#database
        .query<MeetingRow, [string]>(
          'SELECT id, note_id, title, status, paused_at, kind, started_at, ended_at, notes, ' +
            'created_at, updated_at FROM meetings WHERE id = ? AND note_id IS NOT NULL'
        )
        .get(id);
      if (row === null) {
        return null;
      }
      if (!isKind(row.kind)) {
        throw AppError.internal('A stored meeting kind is not valid.');
      }
      const segments = this.#database
        .query<SegmentRow, [string]>(
          'SELECT position, start_ms, end_ms, speaker, source, text FROM meeting_segments ' +
            'WHERE meeting_id = ? ORDER BY position ASC'
        )
        .all(id)
        .map(toSegment);
      return {
        id: row.id as MeetingId,
        noteId: row.note_id,
        title: row.title,
        status: toStatus(row),
        kind: row.kind,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        notes: row.notes,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        segments
      };
    });
    // One read transaction: the meeting and its segments are one snapshot.
    return run.deferred();
  }
}
