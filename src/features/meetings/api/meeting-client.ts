import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import type {
  AudioSource,
  MeetingChangedPayload,
  MeetingDetailDto,
  MeetingDto,
  MeetingKind,
  MeetingLevelDto
} from './meeting.contracts';
import { MEETING_CHANGED_EVENT } from './meeting.contracts';

/**
 * Fires after any recording command ran, whichever window ran it. The caller
 * owns the returned `unlisten`.
 */
export function onMeetingChanged(
  handler: (payload: MeetingChangedPayload) => void
): Promise<UnlistenFn> {
  return ipcListen<MeetingChangedPayload>(MEETING_CHANGED_EVENT, handler);
}

export function createMeeting(title: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('create_meeting', { request: { title } });
}

export function getMeetingForNote(noteId: string): Promise<MeetingDetailDto> {
  return ipcInvoke<MeetingDetailDto>('get_meeting_for_note', {
    request: { noteId }
  });
}

export function getMeeting(meetingId: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('get_meeting', { request: { meetingId } });
}

/**
 * Dismisses the popup (Escape) until the main window is focused again or the
 * recording ends. Showing it is Rust's decision, so there is no show command.
 */
export function hideMeetingPopup(): Promise<void> {
  return ipcInvoke<void>('hide_meeting_popup');
}

/** Starts recording a draft meeting as `kind` (stored with the meeting). */
export function startMeetingRecording(
  meetingId: string,
  kind: MeetingKind
): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('start_meeting_recording', {
    request: { meetingId, kind }
  });
}

export function pauseMeetingRecording(meetingId: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('pause_meeting_recording', {
    request: { meetingId }
  });
}

export function resumeMeetingRecording(meetingId: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('resume_meeting_recording', {
    request: { meetingId }
  });
}

export function toggleMeetingMute(
  meetingId: string,
  source: AudioSource
): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('toggle_meeting_mute', {
    request: { meetingId, source }
  });
}

export function stopMeetingRecording(meetingId: string): Promise<MeetingDto> {
  return ipcInvoke<MeetingDto>('stop_meeting_recording', {
    request: { meetingId }
  });
}

export function getMeetingRecordingLevel(
  meetingId: string
): Promise<MeetingLevelDto> {
  return ipcInvoke<MeetingLevelDto>('get_meeting_recording_level', {
    request: { meetingId }
  });
}
