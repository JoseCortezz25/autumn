import { z } from 'zod';
import type { Meeting } from '../features/meetings/meeting-domain';
import type { MeetingRepository } from '../features/meetings/meeting-repository';
import { getMeeting } from '../features/meetings/meeting-service';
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

/** Read-only meeting tools: meetings are recorded and edited in the app only. */
export const MEETING_TOOLS: ReadonlyArray<ToolDefinition<MeetingRepository>> = [
  defineTool({
    name: 'get_meeting',
    title: 'Get meeting',
    description:
      'Read one meeting by the id in a `<!-- meeting: <meeting-id> -->` line of a note: its ' +
      'title, `status` (draft, recording, paused or ended), `kind` (in_person or virtual), ' +
      '`startedAt` / `endedAt`, its own Markdown `notes` (separate from the note content) and ' +
      'its transcript `segments` in order (`startMs` / `endMs` from the start of the recording, ' +
      '`source`: microphone is the user, system is the other people on a call). The transcript ' +
      'is empty until the app has transcribed the recording. Meetings are recorded and edited ' +
      'in the app only; this server cannot change them. Timestamps are Unix epoch milliseconds.',
    inputSchema: {
      id: z
        .string()
        .describe('Meeting id (UUID) from a `<!-- meeting: <id> -->` line.')
    },
    annotations: READ_ONLY,
    run: (repository: MeetingRepository, { id }) => ({
      meeting: meetingToDto(getMeeting(repository, id))
    })
  })
];
