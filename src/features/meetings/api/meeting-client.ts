import { ipcInvoke } from '@/shared/ipc/client';
import type { MeetingDetailDto, MeetingDto } from './meeting.contracts';

export function listMeetings(): Promise<MeetingDto[]> {
  return ipcInvoke<MeetingDto[]>('list_meetings');
}

export function createMeeting(title: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('create_meeting', { request: { title } });
}

export function getMeeting(meetingId: string): Promise<MeetingDetailDto> {
  return ipcInvoke<MeetingDetailDto>('get_meeting', { request: { meetingId } });
}

export function updateMeetingTitle(
  meetingId: string,
  expectedVersion: number,
  title: string
): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('update_meeting_title', {
    request: { meetingId, expectedVersion, title }
  });
}

export function deleteMeeting(meetingId: string): Promise<void> {
  return ipcInvoke<void>('delete_meeting', { request: { meetingId } });
}
