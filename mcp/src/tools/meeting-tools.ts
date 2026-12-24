import { z } from 'zod';
import type { Meeting, MeetingSummary } from '../features/meetings/meeting-domain';
import {
  MEETING_KINDS,
  MEETING_STATUSES
} from '../features/meetings/meeting-domain';
import type { MeetingRepository } from '../features/meetings/meeting-repository';
import { getMeeting, listMeetings } from '../features/meetings/meeting-service';
import { MAX_SEARCH_RESULTS } from '../shared/contract';
import { READ_ONLY } from './tool-annotations';
import { defineTool } from './tool-definition';
import type { ToolDefinition } from './tool-definition';

/** Everything a meeting tool returns; never audio file names or paths. */
export function meetingToDto(meeting: Meeting): Record<string, unknown> {
  return {
    id: meeting.id,
    noteId: meeting.noteId,
    title: meeting.title,
    status: meeting.status,
    kind: meeting.kind,
    startedAt: meeting.startedAt,
    endedAt: meeting.endedAt,
    notes: meeting.notes,
    createdAt: meeting.createdAt,
    updatedAt: meeting.updatedAt,
    segments: meeting.segments.map(segment => ({
      startMs: segment.startMs,
      endMs: segment.endMs,
      speaker: segment.speaker,
      source: segment.source,
      text: segment.text
    }))
  };
}

function meetingSummaryToDto(summary: MeetingSummary): Record<string, unknown> {
  return {
    id: summary.id,
    noteId: summary.noteId,
    noteTitle: summary.noteTitle,
    title: summary.title,
    status: summary.status,
    kind: summary.kind,
    startedAt: summary.startedAt,
    endedAt: summary.endedAt,
    segmentCount: summary.segmentCount,
    snippet: summary.snippet,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt
  };
}

/** Read-only meeting tools: meetings are recorded and edited in the app only. */
export const MEETING_TOOLS: ReadonlyArray<ToolDefinition<MeetingRepository>> = [
  defineTool({
    name: 'list_meetings',
    title: 'List meetings',
    description:
      'List and search meetings across the workspace (newest first) without dumping full ' +
      'transcripts; call get_meeting for the full notes and transcript segments. ' +
      'Optionally filter by `noteId` (host note), `status` (`draft`, `recording`, `paused`, `ended`), ' +
      '`kind` (`in_person`, `virtual`), or `query` (Unicode-friendly token search across meeting ' +
      'title, meeting notes, and transcript segments, returning a `snippet`), plus `limit` / `offset`. ' +
      'Returns `{ meetings, total, hasMore }`. Timestamps are Unix epoch milliseconds.',
    inputSchema: {
      noteId: z
        .string()
        .optional()
        .describe('Only meetings hosted by this note (UUID).'),
      status: z
        .enum(MEETING_STATUSES)
        .optional()
        .describe('Filter by status: `draft`, `recording`, `paused`, or `ended`.'),
      kind: z
        .enum(MEETING_KINDS)
        .optional()
        .describe('Filter by kind: `in_person` or `virtual`.'),
      query: z
        .string()
        .optional()
        .describe('Search text across meeting title, meeting notes, and transcript segments.'),
      limit: z
        .number()
        .int()
        .optional()
        .describe(`Maximum number of meetings to return (1-${MAX_SEARCH_RESULTS}).`),
      offset: z
        .number()
        .int()
        .optional()
        .describe('Number of matching meetings to skip (default 0).')
    },
    annotations: READ_ONLY,
    run: (
      repository: MeetingRepository,
      { noteId, status, kind, query, limit, offset }
    ) => {
      const page = listMeetings(repository, {
        noteId,
        status,
        kind,
        query,
        limit,
        offset
      });
      return {
        meetings: page.meetings.map(meetingSummaryToDto),
        total: page.total,
        hasMore: page.hasMore
      };
    }
  }),

  defineTool({
    name: 'get_meeting',
    title: 'Get meeting',
    description:
      'Read one meeting by the id from list_meetings or a `<!-- meeting: <meeting-id> -->` line ' +
      'of a note: its title, `status` (draft, recording, paused or ended), `kind` (in_person or ' +
      'virtual), `startedAt` / `endedAt`, its own Markdown `notes` (separate from the note content) ' +
      'and its transcript `segments` in order (`startMs` / `endMs` from the start of the recording, ' +
      '`source`: microphone is the user, system is the other people on a call). The transcript ' +
      'is empty until the app has transcribed the recording. Meetings are recorded and edited ' +
      'in the app only; this server cannot change them. Timestamps are Unix epoch milliseconds.',
    inputSchema: {
      id: z
        .string()
        .describe('Meeting id (UUID) from list_meetings or a `<!-- meeting: <id> -->` line.')
    },
    annotations: READ_ONLY,
    run: (repository: MeetingRepository, { id }) => ({
      meeting: meetingToDto(getMeeting(repository, id))
    })
  })
];
