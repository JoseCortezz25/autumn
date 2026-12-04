import { AppError } from '../../shared/app-error';
import type { Meeting } from './meeting-domain';
import { parseMeetingId } from './meeting-domain';
import type { MeetingRepository } from './meeting-repository';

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
