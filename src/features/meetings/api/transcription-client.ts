import { ipcInvoke } from '@/shared/ipc/client';
import type { TranscriptionStatusDto } from './transcription.contracts';

export function startTranscription(
  meetingId: string
): Promise<TranscriptionStatusDto> {
  return ipcInvoke<TranscriptionStatusDto>('start_transcription', {
    request: { meetingId }
  });
}

/** `null` when the meeting was never transcribed. */
export function getTranscriptionStatus(
  meetingId: string
): Promise<TranscriptionStatusDto | null> {
  return ipcInvoke<TranscriptionStatusDto | null>('get_transcription_status', {
    request: { meetingId }
  });
}

export function cancelTranscription(
  meetingId: string
): Promise<TranscriptionStatusDto> {
  return ipcInvoke<TranscriptionStatusDto>('cancel_transcription', {
    request: { meetingId }
  });
}
