import { AppError } from '../../shared/app-error';
import { MAX_SEARCH_RESULTS } from '../../shared/contract';
import { parseNoteId, parseSearchQuery } from '../notes/note-domain';
import { buildSnippet, foldForSearch } from '../notes/note-snippet';
import type {
  Meeting,
  MeetingKind,
  MeetingStatus,
  MeetingSummary
} from './meeting-domain';
import { parseMeetingId } from './meeting-domain';
import type { MeetingRepository } from './meeting-repository';

export interface ListMeetingsInput {
  noteId?: string;
  status?: MeetingStatus;
  kind?: MeetingKind;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface MeetingListPage {
  meetings: MeetingSummary[];
  total: number;
  hasMore: boolean;
}

export function listMeetings(
  repository: MeetingRepository,
  input: ListMeetingsInput = {}
): MeetingListPage {
  const noteId =
    input.noteId !== undefined ? parseNoteId(input.noteId) : undefined;
  const parsedQuery =
    input.query !== undefined ? parseSearchQuery(input.query) : '';
  const limit = input.limit;
  if (
    limit !== undefined &&
    (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_RESULTS)
  ) {
    throw AppError.validation(
      `The limit must be an integer from 1 to ${MAX_SEARCH_RESULTS}.`
    );
  }
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw AppError.validation('The offset must be a non-negative integer.');
  }

  const candidates = repository.list({
    noteId,
    status: input.status,
    kind: input.kind
  });

  const foldedQuery = foldForSearch(parsedQuery);
  const tokens =
    foldedQuery === ''
      ? []
      : foldedQuery.split(/\s+/).filter(token => token.length > 0);

  const matched: MeetingSummary[] = [];
  for (const item of candidates) {
    let snippet: string | null = null;
    if (tokens.length > 0) {
      const haystack = foldForSearch(
        `${item.title} ${item.notes} ${item.transcriptText}`
      );
      if (!tokens.every(token => haystack.includes(token))) {
        continue;
      }
      snippet =
        buildSnippet(item.notes, parsedQuery, tokens) ??
        buildSnippet(item.transcriptText, parsedQuery, tokens);
    }
    matched.push({
      id: item.id,
      noteId: item.noteId,
      noteTitle: item.noteTitle,
      title: item.title,
      status: item.status,
      kind: item.kind,
      startedAt: item.startedAt,
      endedAt: item.endedAt,
      segmentCount: item.segmentCount,
      snippet,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    });
  }

  const total = matched.length;
  const page =
    limit !== undefined
      ? matched.slice(offset, offset + limit)
      : offset > 0
        ? matched.slice(offset)
        : matched;
  return {
    meetings: page,
    total,
    hasMore: offset + page.length < total
  };
}

export function getMeeting(
  repository: MeetingRepository,
  meetingId: string
): Meeting {
  const meeting = repository.get(parseMeetingId(meetingId));
  if (meeting === null) {
    throw AppError.notFound('The meeting does not exist.');
  }
  return meeting;
}
