import { ipcInvoke, ipcListen } from '@/shared/ipc/client';
import type { UnlistenFn } from '@/shared/ipc/client';
import { CALL_MEETING_CREATED_EVENT } from './call-detection.contracts';
import type {
  CallDetectionSettingDto,
  CallMeetingDto
} from './call-detection.contracts';

/** Main window: whether the app watches for calls (persisted in Rust). */
export async function getCallDetection(): Promise<boolean> {
  const dto = await ipcInvoke<CallDetectionSettingDto>('get_call_detection');
  return dto.isEnabled;
}

export async function setCallDetection(isEnabled: boolean): Promise<boolean> {
  const dto = await ipcInvoke<CallDetectionSettingDto>('set_call_detection', {
    request: { isEnabled }
  });
  return dto.isEnabled;
}

/** Prompt window: records the detected call in a new meeting titled `title`. */
export function acceptCallPrompt(title: string): Promise<CallMeetingDto> {
  return ipcInvoke<CallMeetingDto>('accept_call_prompt', {
    request: { title }
  });
}

/** Prompt window: "Not now". */
export function dismissCallPrompt(): Promise<void> {
  return ipcInvoke<void>('dismiss_call_prompt');
}

/** Main window: fires after "Record" created a meeting. The caller owns `unlisten`. */
export function onCallMeetingCreated(
  handler: (payload: CallMeetingDto) => void
): Promise<UnlistenFn> {
  return ipcListen<CallMeetingDto>(CALL_MEETING_CREATED_EVENT, handler);
}
